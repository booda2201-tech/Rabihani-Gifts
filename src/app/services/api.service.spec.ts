import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ApiService, normalizeAssignments, normalizeAuthResponse } from './api.service';

describe('ApiService', () => {
  let service: ApiService;
  let http: HttpTestingController;
  // In unit tests Angular runs in dev mode, so ApiService uses same-origin /api.
  const baseUrl = '/api';

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule]
    });
    service = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('posts admin scanner login', () => {
    service.login({ emailOrPhone: 'a@b.com', password: 'x' }).subscribe();
    const req = http.expectOne(`${baseUrl}/Auth/adminScannerLogin`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ emailOrPhone: 'a@b.com', password: 'x' });
    req.flush({ token: 't', userId: '1' });
  });

  it('resolves customer qr', () => {
    let name: string | null | undefined;
    service.resolveUserQr({ publicCode: 'CUST-1' }).subscribe((res) => (name = res.displayName));
    const req = http.expectOne(`${baseUrl}/UserQr/resolve`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ publicCode: 'CUST-1' });
    req.flush({ DisplayName: 'أحمد' });
    expect(name).toBe('أحمد');
  });

  it('creates invoice claim as multipart form-data with PascalCase keys', () => {
    const blob = new Blob(['img'], { type: 'image/jpeg' });
    service.createInvoiceClaim({
      publicCode: 'CUST-1',
      invoiceNumber: '123',
      invoiceDate: '2026-12-08',
      netAmount: 150.5,
      invoiceImage: blob,
      branchId: 9,
      idempotencyKey: 'key-1',
      imageFileName: 'invoice.jpg'
    }).subscribe();

    const req = http.expectOne(`${baseUrl}/InvoiceClaims`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body instanceof FormData).toBeTrue();
    const form = req.request.body as FormData;
    expect(form.get('PublicCode')).toBe('CUST-1');
    expect(form.get('InvoiceNumber')).toBe('123');
    expect(form.get('InvoiceDate')).toBe('2026-12-08');
    expect(form.get('NetAmount')).toBe('150.5');
    expect(form.get('BranchId')).toBe('9');
    expect(form.get('IdempotencyKey')).toBe('key-1');
    expect(form.get('InvoiceImage')).toBeTruthy();
    expect(req.request.headers.has('Content-Type')).toBeFalse();
    req.flush({
      invoiceClaimId: 1,
      pointsAdded: 30,
      currentBalance: 130,
      alreadyProcessed: false
    });
  });

  it('submits an invoice claim without a branch', () => {
    const blob = new Blob(['img'], { type: 'image/jpeg' });
    service.createInvoiceClaim({
      publicCode: 'CUST-1',
      invoiceNumber: '9251',
      invoiceDate: '2026-12-17',
      netAmount: 126,
      invoiceImage: blob,
      idempotencyKey: 'key-2'
    }).subscribe();

    const req = http.expectOne(`${baseUrl}/InvoiceClaims`);
    const form = req.request.body as FormData;
    expect(form.get('PublicCode')).toBe('CUST-1');
    expect(form.get('NetAmount')).toBe('126');
    expect(form.has('BranchId')).toBeFalse();
    req.flush({ invoiceClaimId: 2, pointsAdded: 10, currentBalance: 10, alreadyProcessed: false });
  });

  it('reads login branches when the API uses PascalCase', () => {
    let auth: { token: string | null; userId: string | null; branches?: Array<{ branchId: number }> | null } | undefined;
    service.login({ emailOrPhone: 'a', password: 'b' }).subscribe((res) => (auth = res));
    const req = http.expectOne(`${baseUrl}/Auth/adminScannerLogin`);
    req.flush({
      Token: 't',
      UserId: 'u1',
      Branches: [{ BranchId: '4', BranchName: 'مدينة نصر', CompanyName: 'رابحاني', CompanyId: '2' }]
    });
    expect(auth?.token).toBe('t');
    expect(auth?.userId).toBe('u1');
    expect(auth?.branches?.[0].branchId).toBe(4);
  });

  it('reads scanner assignments from wrapped PascalCase payloads', () => {
    expect(normalizeAssignments({
      data: [{ BranchId: '5', BranchName: 'المعادي', CompanyName: 'رابحاني', CompanyId: 8, IsActive: true }]
    })[0].branchId).toBe(5);
    expect(normalizeAuthResponse({ Token: 'x', UserId: 'u' }).userId).toBe('u');
  });

  it('loads active scanner assignments', () => {
    service.getScannerAssignments('user-1', true).subscribe();
    const req = http.expectOne((r) => r.url === `${baseUrl}/ScannerAssignments`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('scannerId')).toBe('user-1');
    expect(req.request.params.get('isActive')).toBe('true');
    req.flush([]);
  });

  it('validates gift codes against the gifts API host', () => {
    let result: { valid: boolean | null; message: string | null } | undefined;
    service.validateGift(' 01012345678 ', ' ABC ').subscribe((res) => (result = res));

    const req = http.expectOne((r) => r.url === '/gift-api/WinnerRedemption/validate');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('phoneNumber')).toBe('01012345678');
    expect(req.request.params.get('code')).toBe('ABC');
    req.flush({ Valid: false, Message: 'الكود غير صحيح أو لا يطابق رقم التليفون.' });

    expect(result).toEqual({
      valid: false,
      message: 'الكود غير صحيح أو لا يطابق رقم التليفون.'
    });
  });
});
