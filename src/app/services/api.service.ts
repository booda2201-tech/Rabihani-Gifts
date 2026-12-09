import { Injectable, isDevMode } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

/** Production/staging cashier API host. */
export const API_BASE_URL = 'http://alhendalcompany-001-site2.stempurl.com/api';

export interface LoginRequest {
  emailOrPhone: string;
  password: string;
}

/** OpenAPI AuthResponse + optional branches some deployments return on login. */
export interface AuthResponse {
  token: string | null;
  userId: string | null;
  email: string | null;
  phoneNumber: string | null;
  fullName: string | null;
  countryId: number | null;
  userName: string | null;
  role: string | null;
  points: number;
  winsCount: number;
  tier?: number;
  tierName: string | null;
  profileImageUrl: string | null;
  expiresAt: string;
  branches?: ScannerBranchDto[] | null;
}

export interface ScannerBranchDto {
  branchId: number;
  branchName?: string | null;
  companyName?: string | null;
  companyId?: number;
}

export interface ScannerAssignmentResponse {
  id: number;
  scannerId: string | null;
  scannerName: string | null;
  companyId: number;
  companyName: string | null;
  branchId: number;
  branchName: string | null;
  isActive: boolean;
  assignedAt: string;
  assignedByUserId: string | null;
}

export interface UserQrResolveRequest {
  publicCode: string;
}

export interface UserQrResolveResponse {
  displayName: string | null;
}

export interface InvoiceClaimForm {
  publicCode: string;
  invoiceNumber: string;
  invoiceDate: string;
  netAmount: number;
  invoiceImage: Blob;
  branchId: number;
  idempotencyKey: string;
  imageFileName?: string;
}

export interface InvoiceClaimResponse {
  invoiceClaimId: number;
  invoiceNumber: string | null;
  invoiceDate: string;
  netAmount: number;
  pointsPercentage: number;
  pointsAdded: number;
  currentBalance: number;
  auditStatus: number;
  correctionStatus: number;
  createdAt: string;
  rowVersion: string | null;
  alreadyProcessed: boolean;
  userId: string | null;
  companyId: number;
  branchId: number;
  cashierId: string | null;
  reviewNotes: string | null;
  reportedActualNetAmount: number | null;
  reportedCorrectPoints: number | null;
}

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  // Dev uses same-origin /api (works with ngrok + proxy). Prod hits the staging host.
  private baseUrl = isDevMode() ? '/api' : API_BASE_URL;

  constructor(private http: HttpClient) {}

  login(payload: LoginRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.baseUrl}/Auth/adminScannerLogin`, payload);
  }

  getScannerAssignments(scannerId: string, isActive = true): Observable<ScannerAssignmentResponse[]> {
    let params = new HttpParams().set('scannerId', scannerId);
    if (isActive != null) {
      params = params.set('isActive', String(isActive));
    }
    return this.http.get<ScannerAssignmentResponse[]>(`${this.baseUrl}/ScannerAssignments`, { params });
  }

  resolveUserQr(payload: UserQrResolveRequest): Observable<UserQrResolveResponse> {
    const code = String(payload.publicCode || '').trim();
    // OpenAPI: UserQrResolveRequest.publicCode (camelCase JSON)
    return this.http.post<UserQrResolveResponse>(`${this.baseUrl}/UserQr/resolve`, {
      publicCode: code
    });
  }

  /**
   * multipart/form-data — do not set Content-Type manually (browser sets boundary).
   * FormData keys match OpenAPI PascalCase exactly.
   */
  createInvoiceClaim(payload: InvoiceClaimForm): Observable<InvoiceClaimResponse> {
    const form = new FormData();
    form.append('PublicCode', payload.publicCode);
    form.append('InvoiceNumber', payload.invoiceNumber);
    form.append('InvoiceDate', payload.invoiceDate);
    form.append('NetAmount', String(payload.netAmount));
    form.append(
      'InvoiceImage',
      payload.invoiceImage,
      payload.imageFileName || 'invoice.jpg'
    );
    form.append('BranchId', String(payload.branchId));
    form.append('IdempotencyKey', payload.idempotencyKey);

    return this.http.post<InvoiceClaimResponse>(`${this.baseUrl}/InvoiceClaims`, form);
  }

  validateGift(phone: string, code: string): Observable<{ valid?: boolean; message?: string }> {
    const params = new HttpParams()
      .set('phoneNumber', phone)
      .set('code', code);

    return this.http.get<{ valid?: boolean; message?: string }>(
      `${this.baseUrl}/WinnerRedemption/validate`,
      { params }
    );
  }
}
