import { Injectable, isDevMode } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';

/**
 * Live cashier + gifts API.
 * Allows https://rabahni.com (CORS). The stempurl staging host is down (IIS 500.30).
 */
export const API_BASE_URL = 'https://api.rabahni.com/api';

/** Same host. Kept separate so dev can proxy gifts on /gift-api. */
export const GIFTS_API_BASE_URL = 'https://api.rabahni.com/api';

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
  // Dev uses same-origin proxies. Prod hits absolute hosts.
  private baseUrl = isDevMode() ? '/api' : API_BASE_URL;
  private giftsBaseUrl = isDevMode() ? '/gift-api' : GIFTS_API_BASE_URL;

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

  validateGift(phone: string, code: string): Observable<GiftValidateResponse> {
    const params = new HttpParams()
      .set('phoneNumber', String(phone || '').trim())
      .set('code', String(code || '').trim());

    return this.http
      .get<Record<string, unknown>>(`${this.giftsBaseUrl}/WinnerRedemption/validate`, { params })
      .pipe(map((raw) => normalizeGiftValidateResponse(raw)));
  }
}

export interface GiftValidateResponse {
  valid: boolean | null;
  message: string | null;
}

function normalizeGiftValidateResponse(raw: any): GiftValidateResponse {
  if (raw == null || typeof raw !== 'object') {
    return { valid: null, message: null };
  }

  const validRaw = raw.valid ?? raw.Valid;
  const messageRaw = raw.message ?? raw.Message;

  let valid: boolean | null = null;
  if (typeof validRaw === 'boolean') {
    valid = validRaw;
  } else if (typeof validRaw === 'string') {
    if (/^(true|1|yes)$/i.test(validRaw.trim())) {
      valid = true;
    } else if (/^(false|0|no)$/i.test(validRaw.trim())) {
      valid = false;
    }
  }

  const message =
    typeof messageRaw === 'string' && messageRaw.trim()
      ? messageRaw.trim()
      : null;

  return { valid, message };
}
