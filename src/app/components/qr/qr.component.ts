import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild
} from '@angular/core';
import { Router } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { catchError, concatMap } from 'rxjs/operators';
import { ApiService, type InvoiceClaimResponse, type UserQrResolveResponse } from '../../services/api.service';
import { parseCustomerQr } from '../../services/customer-qr';
import { createIdempotencyKey } from '../../services/idempotency';
import { compressInvoiceImage } from '../../services/image-compress';
import { buildPublicCodeCandidates } from '../../services/public-code';
import { ScannerSessionService, type ScannerBranch } from '../../services/scanner-session.service';
import jsQR from 'jsqr';

@Component({
  selector: 'app-qr',
  templateUrl: './qr.component.html',
  styleUrls: ['./qr.component.scss']
})
export class QrComponent implements OnDestroy {
  @ViewChild('video') videoElement?: ElementRef<HTMLVideoElement>;
  @ViewChild('invoiceNumberInput') invoiceNumberInput?: ElementRef<HTMLInputElement>;
  @ViewChild('phoneCamera') phoneCamera?: ElementRef<HTMLInputElement>;
  @ViewChild('galleryInput') galleryInput?: ElementRef<HTMLInputElement>;

  isScanning = false;
  isResolving = false;
  isSubmitting = false;
  isCompressing = false;
  branchMenuOpen = false;

  currentCode = '';
  displayName: string | null = null;
  invoiceNumber = '';
  netAmount = '';
  invoiceDate = todayIsoDate();
  invoicePreview: string | null = null;
  invoiceBlob: Blob | null = null;
  invoiceFileName = 'invoice.jpg';
  idempotencyKey = createIdempotencyKey();

  formError: string | null = null;
  claimResult: InvoiceClaimResponse | null = null;
  manualCode = '';
  lastScannedPreview: string | null = null;
  unresolvedCode: string | null = null;

  stream: MediaStream | null = null;
  animationId = 0;
  private scanLocked = false;
  private pendingScanValue = '';
  private pendingScanHits = 0;

  constructor(
    private apiService: ApiService,
    private session: ScannerSessionService,
    private changeDetector: ChangeDetectorRef,
    private router: Router
  ) {}

  get branches(): ScannerBranch[] {
    return this.session.branches;
  }

  get selectedBranch(): ScannerBranch | null {
    return this.session.selectedBranch;
  }

  get customerReady(): boolean {
    return !!this.currentCode && !this.claimResult;
  }

  get canSubmit(): boolean {
    return this.customerReady
      && !!this.session.branchId
      && !!this.trimmedInvoiceNumber
      && this.parsedNetAmount != null
      && this.parsedNetAmount > 0
      && !!this.invoiceBlob
      && !this.isSubmitting
      && !this.isCompressing
      && !this.isResolving;
  }

  get trimmedInvoiceNumber(): string {
    return this.invoiceNumber.replace(/\s+/g, '').trim();
  }

  get parsedNetAmount(): number | null {
    const raw = this.netAmount.replace(/,/g, '.').trim();
    if (!raw) {
      return null;
    }
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  @HostListener('document:click')
  closeBranchMenu(): void {
    this.branchMenuOpen = false;
  }

  toggleBranchMenu(event: Event): void {
    event.stopPropagation();
    if (this.branches.length < 2) {
      return;
    }
    this.branchMenuOpen = !this.branchMenuOpen;
  }

  selectBranch(branchId: number, event: Event): void {
    event.stopPropagation();
    this.session.selectBranch(branchId);
    this.branchMenuOpen = false;
  }

  async startScanning() {
    if (this.isResolving || this.isSubmitting) {
      return;
    }

    this.formError = null;
    this.scanLocked = false;
    this.stopCamera();
    this.isScanning = true;
    this.changeDetector.detectChanges();

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      await this.bindVideoStream();
    } catch {
      this.isScanning = false;
      this.formError = 'تعذر الوصول للكاميرا';
      this.changeDetector.detectChanges();
    }
  }

  scanLoop() {
    if (!this.isScanning || this.scanLocked || this.isResolving) {
      return;
    }

    const videoRef = this.videoElement?.nativeElement;
    if (videoRef && videoRef.readyState === videoRef.HAVE_ENOUGH_DATA) {
      const canvas = document.createElement('canvas');
      canvas.width = videoRef.videoWidth;
      canvas.height = videoRef.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(videoRef, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code?.data) {
          this.onScanFrame(code.data);
          return;
        }
      }
    }

    this.animationId = requestAnimationFrame(() => this.scanLoop());
  }

  /** Require the same QR payload on consecutive frames to avoid partial reads. */
  private onScanFrame(raw: string) {
    const value = String(raw || '').trim();
    if (!value) {
      this.pendingScanValue = '';
      this.pendingScanHits = 0;
      this.animationId = requestAnimationFrame(() => this.scanLoop());
      return;
    }

    if (value === this.pendingScanValue) {
      this.pendingScanHits += 1;
    } else {
      this.pendingScanValue = value;
      this.pendingScanHits = 1;
    }

    if (this.pendingScanHits < 2) {
      this.animationId = requestAnimationFrame(() => this.scanLoop());
      return;
    }

    this.pendingScanValue = '';
    this.pendingScanHits = 0;
    void this.onCodeResult(value);
  }

  async onCodeResult(result: string) {
    if (this.scanLocked || this.isResolving || this.currentCode) {
      return;
    }

    const profile = parseCustomerQr(result);
    const candidates = buildPublicCodeCandidates(result, profile.publicCode);

    if (!candidates.length) {
      this.formError = 'كود العميل غير صالح';
      return;
    }

    this.scanLocked = true;
    this.stopCamera();
    this.isScanning = false;
    this.isResolving = true;
    this.formError = null;
    this.claimResult = null;
    this.lastScannedPreview = candidates[0];
    console.info('[UserQr/resolve] candidates', candidates);
    this.changeDetector.detectChanges();

    this.resolveCandidatesFallback(candidates, 0, null).subscribe({
      next: ({ code, res }) => {
        this.isResolving = false;
        this.currentCode = code;
        this.displayName = res.displayName?.trim() || profile.name || code;
        this.manualCode = '';
        this.ensureIdempotencyKey();
        this.changeDetector.detectChanges();
        setTimeout(() => this.invoiceNumberInput?.nativeElement?.focus(), 60);
      },
      error: (err) => {
        this.isResolving = false;
        this.scanLocked = false;
        this.currentCode = '';
        this.displayName = null;
        this.unresolvedCode = candidates[0] || null;
        this.formError = formatResolveError(err, this.unresolvedCode);
        this.changeDetector.detectChanges();

        if (err?.status === 401 || err?.status === 403) {
          this.session.clear();
          void this.router.navigate(['/login']);
        }
      }
    });
  }

  submitManualCode() {
    const code = this.manualCode.trim();
    if (!code) {
      this.formError = 'اكتب كود العميل أولاً';
      return;
    }
    this.pendingScanValue = '';
    this.pendingScanHits = 0;
    this.unresolvedCode = null;
    void this.onCodeResult(code);
  }

  rescanCustomer() {
    this.resetClaimFields(false);
    this.currentCode = '';
    this.displayName = null;
    this.claimResult = null;
    this.formError = null;
    this.manualCode = '';
    this.lastScannedPreview = null;
    this.unresolvedCode = null;
    this.scanLocked = false;
    this.regenerateIdempotencyKey();
    void this.startScanning();
  }

  onInvoiceNumberInput(value: string) {
    this.invoiceNumber = value.replace(/\s+/g, '');
  }

  /** Opens the phone's native camera app (capture=environment). */
  openPhoneCamera() {
    if (this.isSubmitting || this.isCompressing) {
      return;
    }
    this.formError = null;
    this.phoneCamera?.nativeElement?.click();
  }

  openGallery() {
    if (this.isSubmitting || this.isCompressing) {
      return;
    }
    this.galleryInput?.nativeElement?.click();
  }

  async onPhoneCameraPhoto(event: Event) {
    await this.onPickedImage(event);
  }

  async onGalleryPhoto(event: Event) {
    await this.onPickedImage(event);
  }

  async setInvoiceImage(file: File) {
    if (!file.type.startsWith('image/')) {
      this.formError = 'يرجى اختيار صورة واضحة للفاتورة';
      return;
    }

    this.isCompressing = true;
    this.formError = null;
    try {
      if (this.invoicePreview) {
        URL.revokeObjectURL(this.invoicePreview);
      }
      const compressed = await compressInvoiceImage(file, file.name);
      this.invoiceBlob = compressed.blob;
      this.invoicePreview = compressed.previewUrl;
      this.invoiceFileName = compressed.fileName;
    } catch {
      this.formError = 'تعذر تجهيز صورة الفاتورة. صوّرها مرة أخرى.';
    } finally {
      this.isCompressing = false;
    }
  }

  retakeInvoice() {
    if (this.invoicePreview) {
      URL.revokeObjectURL(this.invoicePreview);
    }
    this.invoicePreview = null;
    this.invoiceBlob = null;
    this.openPhoneCamera();
  }

  private async onPickedImage(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    await this.setInvoiceImage(file);
  }

  submitClaim() {
    if (!this.canSubmit || !this.invoiceBlob || this.session.branchId == null) {
      this.formError = this.validateFormMessage();
      return;
    }

    this.isSubmitting = true;
    this.formError = null;

    this.apiService.createInvoiceClaim({
      publicCode: this.currentCode,
      invoiceNumber: this.trimmedInvoiceNumber,
      invoiceDate: this.invoiceDate || todayIsoDate(),
      netAmount: this.parsedNetAmount!,
      invoiceImage: this.invoiceBlob,
      branchId: this.session.branchId,
      idempotencyKey: this.idempotencyKey,
      imageFileName: this.invoiceFileName
    }).subscribe({
      next: (res) => {
        this.isSubmitting = false;
        this.claimResult = res;
      },
      error: (err) => {
        this.isSubmitting = false;
        const message = readApiError(err, 'فشل تسجيل الفاتورة');
        this.formError = /الكود غير صحيح|publiccode|public code/i.test(message)
          ? `السيرفر رفض كود العميل (${this.currentCode}). لازم يكون متسجل على سيرفر التجربة.`
          : message;
      }
    });
  }

  nextCustomer() {
    this.resetAll();
    void this.startScanning();
  }

  ngOnDestroy(): void {
    this.stopCamera();
    if (this.invoicePreview) {
      URL.revokeObjectURL(this.invoicePreview);
    }
  }

  private resolveCandidatesFallback(
    candidates: string[],
    index: number,
    lastError: any
  ): Observable<{ code: string; res: UserQrResolveResponse }> {
    if (index >= candidates.length) {
      return throwError(() => lastError || new Error('تعذر التعرف على العميل'));
    }

    const code = candidates[index];
    this.lastScannedPreview = code;
    return this.apiService.resolveUserQr({ publicCode: code }).pipe(
      concatMap((res) => of({ code, res })),
      catchError((err) => {
        const canRetry = (err?.status === 400 || err?.status === 404) && index + 1 < candidates.length;
        return canRetry
          ? this.resolveCandidatesFallback(candidates, index + 1, err)
          : throwError(() => err);
      })
    );
  }

  private async bindVideoStream(): Promise<void> {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      this.changeDetector.detectChanges();
      const video = this.videoElement?.nativeElement;
      if (video && this.stream) {
        video.srcObject = this.stream;
        video.setAttribute('playsinline', 'true');
        video.muted = true;
        await video.play();
        this.animationId = requestAnimationFrame(() => this.scanLoop());
        return;
      }
      await wait(50);
    }

    this.stopCamera();
    this.isScanning = false;
    this.formError = 'تعذر تجهيز الكاميرا. اضغط تشغيل الكاميرا مرة أخرى.';
  }

  private validateFormMessage(): string {
    if (!this.session.branchId) {
      return 'اختر الفرع أولاً';
    }
    if (!this.trimmedInvoiceNumber) {
      return 'أدخل رقم الفاتورة';
    }
    if (this.parsedNetAmount == null || this.parsedNetAmount <= 0) {
      return 'أدخل صافي المبلغ بشكل صحيح';
    }
    if (!this.invoiceBlob) {
      return 'صوّر الفاتورة أولاً';
    }
    return 'أكمل بيانات الفاتورة';
  }

  private resetClaimFields(keepCustomer: boolean) {
    if (this.invoicePreview) {
      URL.revokeObjectURL(this.invoicePreview);
    }
    this.invoiceNumber = '';
    this.netAmount = '';
    this.invoiceDate = todayIsoDate();
    this.invoicePreview = null;
    this.invoiceBlob = null;
    this.invoiceFileName = 'invoice.jpg';
    this.formError = null;
    this.isSubmitting = false;
    this.isCompressing = false;
    if (!keepCustomer) {
      this.claimResult = null;
    }
  }

  private resetAll() {
    this.stopCamera();
    this.isScanning = false;
    this.isResolving = false;
    this.scanLocked = false;
    this.currentCode = '';
    this.displayName = null;
    this.unresolvedCode = null;
    this.lastScannedPreview = null;
    this.manualCode = '';
    this.claimResult = null;
    this.resetClaimFields(false);
    this.regenerateIdempotencyKey();
  }

  private ensureIdempotencyKey() {
    if (!this.idempotencyKey) {
      this.idempotencyKey = createIdempotencyKey();
    }
  }

  private regenerateIdempotencyKey() {
    this.idempotencyKey = createIdempotencyKey();
  }

  private stopCamera() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    cancelAnimationFrame(this.animationId);
  }
}

function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function readApiError(err: any, fallback: string): string {
  if (err?.status === 401 || err?.status === 403) {
    return 'انتهت صلاحية الجلسة. سجّل الدخول مرة أخرى.';
  }

  const payload = err?.error;
  if (typeof payload === 'string' && payload.trim()) {
    return payload.trim();
  }
  if (payload?.message) {
    return String(payload.message);
  }
  if (payload?.title) {
    return String(payload.title);
  }
  if (Array.isArray(payload?.errors)) {
    return payload.errors.join(' — ');
  }
  if (payload?.errors && typeof payload.errors === 'object') {
    const firstValue = Object.values(payload.errors).flat().find(Boolean);
    if (firstValue) {
      return String(firstValue);
    }
  }
  if (err?.status === 0) {
    return 'تعذر الاتصال بالسيرفر. تأكد من الإنترنت وحاول مرة أخرى.';
  }
  return err?.message || fallback;
}

function formatResolveError(err: any, scannedCode: string | null): string {
  const message = readApiError(err, 'تعذر التعرف على العميل');
  const status = err?.status ? `HTTP ${err.status}` : 'HTTP ?';
  if (err?.status === 400 || /الكود غير صحيح/i.test(message)) {
    const codeLine = scannedCode ? `\npublicCode: ${scannedCode}` : '';
    return `الـ API رفض العميل (${status}).\nالطلب واصل للسيرفر، بس الكود مش موجود/مش مقبول عنده.${codeLine}\nابعت للمطور: POST /api/UserQr/resolve + الكود ده.`;
  }
  return `${message} (${status})`;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

