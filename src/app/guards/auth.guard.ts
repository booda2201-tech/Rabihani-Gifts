import { inject } from '@angular/core';
import { Router } from '@angular/router';

export const authGuard = () => {
  const router = inject(Router);
  const token = sessionStorage.getItem('adminToken');

  if (token) {
    return true;
  }

  router.navigate(['/login']);
  return false;
};
