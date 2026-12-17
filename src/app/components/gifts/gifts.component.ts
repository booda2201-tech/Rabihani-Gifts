import { Component } from '@angular/core';
import { ApiService } from '../../services/api.service';

@Component({
  selector: 'app-gifts',
  templateUrl: './gifts.component.html',
  styleUrls: ['./gifts.component.scss']
})
export class GiftsComponent {
  giftForm = {
    phone: '',
    code: ''
  };

  isLoading = false;
  statusMessage = '';
  isSuccess = false;
  isError = false;

  constructor(private apiService: ApiService) {}

  submitGift() {
    if (this.isLoading) {
      return;
    }

    const phone = this.giftForm.phone.trim();
    const code = this.giftForm.code.trim();

    this.isSuccess = false;
    this.isError = false;
    this.statusMessage = '';

    if (!phone || !code) {
      this.showError('ادخل رقم الهاتف وكود الهدية.');
      return;
    }

    this.isLoading = true;
    this.giftForm.phone = phone;
    this.giftForm.code = code;

    this.apiService.validateGift(phone, code).subscribe({
      next: (res) => {
        this.isLoading = false;

        if (res.valid === true) {
          this.isSuccess = true;
          this.isError = false;
          this.statusMessage = res.message || 'تم التحقق من بياناتك بنجاح.';
          return;
        }

        this.showError(
          res.message ||
            (res.valid === false
              ? 'عفواً، بيانات الهدية غير صحيحة.'
              : 'السيرفر رجّع رد غير متوقع. جرّب تاني أو راجع مع الدعم.')
        );
      },
      error: (err) => {
        this.isLoading = false;
        this.showError(readGiftApiError(err));
      }
    });
  }

  private showError(message: string) {
    this.isSuccess = false;
    this.isError = true;
    this.statusMessage = message;
  }
}

function readGiftApiError(err: any): string {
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
  if (payload?.Message) {
    return String(payload.Message);
  }
  if (payload?.title) {
    return String(payload.title);
  }
  if (err?.status === 0) {
    return 'تعذر الاتصال بالسيرفر. تأكد من الإنترنت وحاول مرة أخرى.';
  }
  if (err?.status === 404) {
    return 'مسار التحقق من الهدايا غير موجود على السيرفر.';
  }
  return 'حدث خطأ أثناء التحقق من الهدية. حاول مرة أخرى.';
}
