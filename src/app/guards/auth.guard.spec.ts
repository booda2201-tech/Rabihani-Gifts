import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { authGuard } from './auth.guard';

describe('authGuard', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.removeItem('adminToken');
    TestBed.configureTestingModule({
      imports: [RouterTestingModule]
    });
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('allows access when admin token exists', () => {
    sessionStorage.setItem('adminToken', 'token');
    const allowed = TestBed.runInInjectionContext(() => authGuard());
    expect(allowed).toBeTrue();
  });

  it('redirects to login when token is missing', () => {
    const router = TestBed.inject(Router);
    const navigateSpy = spyOn(router, 'navigate');
    const allowed = TestBed.runInInjectionContext(() => authGuard());
    expect(allowed).toBeFalse();
    expect(navigateSpy).toHaveBeenCalledWith(['/login']);
  });
});
