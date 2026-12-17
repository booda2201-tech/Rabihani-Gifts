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
  branchId?: number | null;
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
    return this.http
      .post<Record<string, unknown>>(`${this.baseUrl}/Auth/adminScannerLogin`, payload)
      .pipe(map((raw) => normalizeAuthResponse(raw)));
  }

  getScannerAssignments(scannerId: string, isActive = true): Observable<ScannerAssignmentResponse[]> {
    let params = new HttpParams().set('scannerId', scannerId);
    if (isActive != null) {
      params = params.set('isActive', String(isActive));
    }
    return this.http
      .get<unknown>(`${this.baseUrl}/ScannerAssignments`, { params })
      .pipe(map((raw) => normalizeAssignments(raw)));
  }

  resolveUserQr(payload: UserQrResolveRequest): Observable<UserQrResolveResponse> {
    const code = String(payload.publicCode || '').trim();
    // OpenAPI: UserQrResolveRequest.publicCode (camelCase JSON)
    return this.http
      .post<Record<string, unknown>>(`${this.baseUrl}/UserQr/resolve`, { publicCode: code })
      .pipe(map((raw) => ({
        displayName: textOrNull(raw?.['displayName'] ?? raw?.['DisplayName'])
      })));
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
    if (payload.branchId != null) {
      form.append('BranchId', String(payload.branchId));
    }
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

export function normalizeAuthResponse(raw: any): AuthResponse {
  const branchesRaw = raw?.branches ?? raw?.Branches;
  return {
    token: raw?.token ?? raw?.Token ?? null,
    userId: raw?.userId ?? raw?.UserId ?? null,
    email: raw?.email ?? raw?.Email ?? null,
    phoneNumber: raw?.phoneNumber ?? raw?.PhoneNumber ?? null,
    fullName: raw?.fullName ?? raw?.FullName ?? null,
    countryId: raw?.countryId ?? raw?.CountryId ?? null,
    userName: raw?.userName ?? raw?.UserName ?? null,
    role: raw?.role ?? raw?.Role ?? null,
    points: Number(raw?.points ?? raw?.Points ?? 0),
    winsCount: Number(raw?.winsCount ?? raw?.WinsCount ?? 0),
    tier: raw?.tier ?? raw?.Tier,
    tierName: raw?.tierName ?? raw?.TierName ?? null,
    profileImageUrl: raw?.profileImageUrl ?? raw?.ProfileImageUrl ?? null,
    expiresAt: raw?.expiresAt ?? raw?.ExpiresAt ?? '',
    branches: Array.isArray(branchesRaw) ? branchesRaw.map(normalizeBranchDto) : null
  };
}

function normalizeBranchDto(raw: any): ScannerBranchDto {
  const companyIdRaw = raw?.companyId ?? raw?.CompanyId;
  const companyId = companyIdRaw == null || companyIdRaw === '' ? undefined : Number(companyIdRaw);
  return {
    branchId: Number(raw?.branchId ?? raw?.BranchId),
    branchName: raw?.branchName ?? raw?.BranchName ?? null,
    companyName: raw?.companyName ?? raw?.CompanyName ?? null,
    companyId: companyId != null && Number.isFinite(companyId) ? companyId : undefined
  };
}

export function normalizeAssignments(raw: unknown): ScannerAssignmentResponse[] {
  const rows = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as any)?.items)
      ? (raw as any).items
      : Array.isArray((raw as any)?.data)
        ? (raw as any).data
        : [];

  return rows.map((item: any) => ({
    id: Number(item?.id ?? item?.Id ?? 0),
    scannerId: item?.scannerId ?? item?.ScannerId ?? null,
    scannerName: item?.scannerName ?? item?.ScannerName ?? null,
    companyId: Number(item?.companyId ?? item?.CompanyId),
    companyName: item?.companyName ?? item?.CompanyName ?? null,
    branchId: Number(item?.branchId ?? item?.BranchId),
    branchName: item?.branchName ?? item?.BranchName ?? null,
    isActive: (item?.isActive ?? item?.IsActive) !== false,
    assignedAt: item?.assignedAt ?? item?.AssignedAt ?? '',
    assignedByUserId: item?.assignedByUserId ?? item?.AssignedByUserId ?? null
  }));
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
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
