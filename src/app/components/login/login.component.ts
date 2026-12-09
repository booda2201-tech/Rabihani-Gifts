import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { ApiService, type AuthResponse } from '../../services/api.service';
import {
  mapAssignmentBranches,
  mapLoginBranches,
  ScannerSessionService,
  type ScannerBranch
} from '../../services/scanner-session.service';
import Swal from 'sweetalert2';

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss']
})
export class LoginComponent {
  loginData = { emailOrPhone: '', password: '' };
  isLoggingIn = false;

  constructor(
    private apiService: ApiService,
    private session: ScannerSessionService,
    private router: Router
  ) {}

  onLogin() {
    if (!this.loginData.emailOrPhone || !this.loginData.password) {
      Swal.fire('تنبيه', 'يرجى إدخال اسم المستخدم وكلمة المرور', 'warning');
      return;
    }

    this.isLoggingIn = true;
    // Clear any previous session so a stale token cannot interfere.
    this.session.clear();

    this.apiService.login({
      emailOrPhone: this.loginData.emailOrPhone.trim(),
      password: this.loginData.password
    }).pipe(
      switchMap((auth) => {
        if (!auth?.token) {
          throw new Error('لم يتم إرجاع توكن الدخول');
        }

        this.session.saveAuth(auth);
        return this.loadBranches(auth).pipe(
          map((branches) => ({ auth, branches }))
        );
      })
    ).subscribe({
      next: ({ auth, branches }) => {
        this.session.setBranches(branches);
        this.isLoggingIn = false;

        if (!branches.length) {
          Swal.fire(
            'تنبيه',
            'تم تسجيل الدخول، لكن لا يوجد فرع نشط مرتبط بهذا الحساب.',
            'warning'
          ).then(() => this.router.navigate(['/home']));
          return;
        }

        Swal.fire({
          title: `أهلاً بك يا ${auth.fullName || 'الكاشير'}`,
          text: 'تم تسجيل الدخول بنجاح',
          icon: 'success',
          timer: 1200,
          showConfirmButton: false
        }).then(() => this.router.navigate(['/home']));
      },
      error: (err) => {
        this.isLoggingIn = false;
        Swal.fire('فشل الدخول', readLoginError(err), 'error');
      }
    });
  }

  private loadBranches(auth: AuthResponse) {
    const fromLogin = mapLoginBranches(auth.branches);
    if (fromLogin.length) {
      return of(fromLogin);
    }

    if (!auth.userId) {
      return of([] as ScannerBranch[]);
    }

    return this.apiService.getScannerAssignments(auth.userId, true).pipe(
      map((assignments) => mapAssignmentBranches(assignments || [])),
      catchError(() => of([] as ScannerBranch[]))
    );
  }
}

function readLoginError(err: any): string {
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
  if (err?.status === 401 || err?.status === 403) {
    return 'البريد أو رقم التليفون أو كلمة المرور غير صحيحة';
  }
  if (err?.status === 0) {
    return 'تعذر الاتصال بالسيرفر. تأكد من الإنترنت وحاول مرة أخرى.';
  }
  return err?.message || 'بيانات الدخول غير صحيحة';
}
