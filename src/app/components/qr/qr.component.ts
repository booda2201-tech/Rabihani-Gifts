import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild
} from '@angular/core';
import { Subscription } from 'rxjs';
import { ApiService, type InvoiceClaimResponse } from '../../services/api.service';
import { normalizeDigits, parseAmount } from '../../services/amount';
import { parseCustomerQr } from '../../services/customer-qr';
import { createIdempotencyKey } from '../../services/idempotency';
import { compressInvoiceImage } from '../../services/image-compress';
import { mapAssignmentBranches, ScannerSessionService, type ScannerBranch } from '../../services/scanner-session.service';
import jsQR from 'jsqr';

@Component({
  selector: 'app-qr',
  templateUrl: './qr.component.html',
  styleUrls: ['./qr.component.scss']
})
export class QrComponent implements OnInit, OnDestroy {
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

  stream: MediaStream | null = null;
  animationId = 0;
  private scanLocked = false;
  private pendingScanValue = '';
  private pendingScanHits = 0;
  private branchesSub?: Subscription;
  private resolveSub?: Subscription;

  constructor(
    private apiService: ApiService,
    private session: ScannerSessionService,
    private changeDetector: ChangeDetectorRef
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
    return parseAmount(this.netAmount);
  }

  get submitBlocker(): string {
    return this.validateFormMessage();
  }

  ngOnInit(): void {
    this.ensureBranches();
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

  onCodeResult(result: string) {
    if (this.scanLocked || this.isResolving || this.isSubmitting || this.currentCode) {
      return;
    }

    const raw = String(result || '').trim();
    if (!raw) {
      this.formError = 'كود العميل غير صالح';
      this.changeDetector.detectChanges();
      return;
    }

    const profile = parseCustomerQr(raw);
    const publicCode = profile.publicCode || raw;
    this.scanLocked = true;
    this.stopCamera();
    this.isScanning = false;
    this.isResolving = true;
    this.formError = null;
    this.claimResult = null;
    this.currentCode = '';
    this.displayName = null;
    this.manualCode = '';
    this.ensureIdempotencyKey();
    this.changeDetector.detectChanges();
    this.resolveCustomer(publicCode, profile.name?.trim() || '');
  }

  /** OpenAPI: POST /api/UserQr/resolve, then show displayName. A failed lookup still opens the invoice form. */
  private resolveCustomer(publicCode: string, fallbackName: string): void {
    this.resolveSub?.unsubscribe();
    this.resolveSub = this.apiService.resolveUserQr({ publicCode }).subscribe({
      next: (res) => this.openInvoiceForm(publicCode, res.displayName?.trim() || fallbackName),
      error: () => this.openInvoiceForm(publicCode, fallbackName)
    });
  }

  private openInvoiceForm(publicCode: string, name: string): void {
    this.currentCode = publicCode;
    this.displayName = name || publicCode;
    this.isResolving = false;
    this.changeDetector.detectChanges();
    setTimeout(() => this.invoiceNumberInput?.nativeElement?.focus(), 60);
  }

  submitManualCode() {
    const code = this.manualCode.trim();
    if (!code) {
      this.formError = 'اكتب كود العميل أولاً';
      return;
    }
    this.pendingScanValue = '';
    this.pendingScanHits = 0;
    this.onCodeResult(code);
  }

  rescanCustomer() {
    this.resolveSub?.unsubscribe();
    this.resetClaimFields(false);
    this.currentCode = '';
    this.displayName = null;
    this.claimResult = null;
    this.formError = null;
    this.manualCode = '';
    this.scanLocked = false;
    this.regenerateIdempotencyKey();
    void this.startScanning();
  }

  onInvoiceNumberInput(value: string) {
    this.invoiceNumber = normalizeDigits(value).replace(/\s+/g, '');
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
    const type = (file.type || '').toLowerCase();
    if (type && type !== 'application/octet-stream' && !type.startsWith('image/')) {
      this.formError = 'يرجى اختيار صورة واضحة للفاتورة';
      this.changeDetector.detectChanges();
      return;
    }

    this.isCompressing = true;
    this.formError = null;
    this.changeDetector.detectChanges();
    try {
      const compressed = await compressInvoiceImage(file, file.name || 'invoice.jpg');
      if (this.invoicePreview) {
        URL.revokeObjectURL(this.invoicePreview);
      }
      this.invoiceBlob = compressed.blob;
      this.invoicePreview = compressed.previewUrl;
      this.invoiceFileName = compressed.fileName;
    } catch {
      this.invoiceBlob = null;
      this.formError = 'تعذر تجهيز صورة الفاتورة. صوّرها مرة أخرى.';
    } finally {
      this.isCompressing = false;
      this.changeDetector.detectChanges();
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
    if (!this.canSubmit || !this.invoiceBlob) {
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
        this.changeDetector.detectChanges();
      },
      error: (err) => {
        this.isSubmitting = false;
        const message = readApiError(err, 'فشل تسجيل الفاتورة');
        this.formError = /الكود غير صحيح|publiccode|public code/i.test(message)
          ? `السيرفر رفض كود العميل (${this.currentCode}). لازم يكون متسجل على سيرفر التجربة.`
          : message;
        this.changeDetector.detectChanges();
      }
    });
  }

  nextCustomer() {
    this.resetAll();
    void this.startScanning();
  }

  ngOnDestroy(): void {
    this.branchesSub?.unsubscribe();
    this.resolveSub?.unsubscribe();
    this.stopCamera();
    if (this.invoicePreview) {
      URL.revokeObjectURL(this.invoicePreview);
    }
  }

  private ensureBranches(): void {
    if (this.session.branches.length || !this.session.userId) {
      return;
    }

    this.branchesSub = this.apiService.getScannerAssignments(this.session.userId, true).subscribe({
      next: (rows) => {
        const branches = mapAssignmentBranches(rows || []);
        if (branches.length) {
          this.session.setBranches(branches);
          this.changeDetector.detectChanges();
        }
      }
    });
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
    this.resolveSub?.unsubscribe();
    this.stopCamera();
    this.isScanning = false;
    this.isResolving = false;
    this.scanLocked = false;
    this.currentCode = '';
    this.displayName = null;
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
  if (err?.status === 401 || err?.status === 403) {
    return 'السيرفر رفض الطلب. الجلسة لسه موجودة، جرّب المسح تاني أو راجع الكود.';
  }
  return err?.message || fallback;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

