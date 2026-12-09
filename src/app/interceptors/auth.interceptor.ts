import { Injectable } from '@angular/core';
import { HttpRequest, HttpHandler, HttpEvent, HttpInterceptor } from '@angular/common/http';
import { Observable } from 'rxjs';

const TOKEN_KEY = 'adminToken';

@Injectable()
export class AuthInterceptor implements HttpInterceptor {

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    // Login/register must not send a stale Bearer token.
    if (this.isPublicAuthRequest(request.url)) {
      return next.handle(request);
    }

    const token = sessionStorage.getItem(TOKEN_KEY);
    if (token) {
      request = request.clone({
        setHeaders: {
          Authorization: `Bearer ${token}`
        }
      });
    }

    return next.handle(request);
  }

  private isPublicAuthRequest(url: string): boolean {
    return /\/api\/Auth\/(adminScannerLogin|adminScannerRegister|forgot-password|reset-password)(\/|$|\?)/i.test(url);
  }
}
