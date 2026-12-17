import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import type { AuthResponse, ScannerAssignmentResponse, ScannerBranchDto } from './api.service';

export interface ScannerBranch {
  branchId: number;
  branchName: string;
  companyName: string;
  companyId?: number;
}

const TOKEN_KEY = 'adminToken';
const SESSION_KEY = 'rabihani.scannerSession.v1';

interface PersistedSession {
  userId: string | null;
  fullName: string | null;
  email: string | null;
  role: string | null;
  branches: ScannerBranch[];
  branchId: number | null;
}

@Injectable({
  providedIn: 'root'
})
export class ScannerSessionService {
  private readonly branchesSubject = new BehaviorSubject<ScannerBranch[]>([]);
  private readonly branchIdSubject = new BehaviorSubject<number | null>(null);

  readonly branches$ = this.branchesSubject.asObservable();
  readonly branchId$ = this.branchIdSubject.asObservable();

  constructor() {
    // Drop any previous persistent login so closing the browser requires login again.
    this.purgeLegacyLocalStorage();
    this.hydrate();
  }

  get token(): string | null {
    return sessionStorage.getItem(TOKEN_KEY);
  }

  get userId(): string | null {
    return this.read()?.userId ?? null;
  }

  get fullName(): string | null {
    return this.read()?.fullName ?? null;
  }

  get branches(): ScannerBranch[] {
    return this.branchesSubject.value;
  }

  get branchId(): number | null {
    return this.branchIdSubject.value;
  }

  get selectedBranch(): ScannerBranch | null {
    const id = this.branchId;
    if (id == null) {
      return null;
    }
    return this.branches.find((branch) => branch.branchId === id) ?? null;
  }

  saveAuth(auth: AuthResponse): void {
    if (auth.token) {
      sessionStorage.setItem(TOKEN_KEY, auth.token);
    }

    const existing = this.read();
    this.write({
      userId: auth.userId ?? existing?.userId ?? null,
      fullName: auth.fullName ?? existing?.fullName ?? null,
      email: auth.email ?? existing?.email ?? null,
      role: auth.role ?? existing?.role ?? null,
      branches: existing?.branches ?? [],
      branchId: existing?.branchId ?? null
    });
  }

  setBranches(branches: ScannerBranch[], preferredBranchId?: number | null): void {
    const unique = dedupeBranches(branches);
    let branchId = preferredBranchId ?? this.branchId;

    if (branchId != null && !unique.some((branch) => branch.branchId === branchId)) {
      branchId = null;
    }

    if (branchId == null && unique.length === 1) {
      branchId = unique[0].branchId;
    }

    if (branchId == null && unique.length > 1) {
      const saved = this.read()?.branchId;
      if (saved != null && unique.some((branch) => branch.branchId === saved)) {
        branchId = saved;
      }
    }

    this.write({
      userId: this.userId,
      fullName: this.fullName,
      email: this.read()?.email ?? null,
      role: this.read()?.role ?? null,
      branches: unique,
      branchId
    });

    this.branchesSubject.next(unique);
    this.branchIdSubject.next(branchId);
  }

  selectBranch(branchId: number): void {
    if (!this.branches.some((branch) => branch.branchId === branchId)) {
      return;
    }

    const session = this.read() || {
      userId: null,
      fullName: null,
      email: null,
      role: null,
      branches: this.branches,
      branchId: null
    };

    this.write({ ...session, branchId });
    this.branchIdSubject.next(branchId);
  }

  clear(): void {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    this.purgeLegacyLocalStorage();
    this.branchesSubject.next([]);
    this.branchIdSubject.next(null);
  }

  private hydrate(): void {
    const session = this.read();
    if (!session) {
      return;
    }
    this.branchesSubject.next(session.branches || []);
    this.branchIdSubject.next(session.branchId ?? null);
  }

  private read(): PersistedSession | null {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) {
        return null;
      }
      return JSON.parse(raw) as PersistedSession;
    } catch {
      return null;
    }
  }

  private write(session: PersistedSession): void {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  private purgeLegacyLocalStorage(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(SESSION_KEY);
  }
}

export function mapLoginBranches(branches: Array<ScannerBranchDto | Record<string, unknown>> | null | undefined): ScannerBranch[] {
  if (!branches?.length) {
    return [];
  }

  return branches
    .map((branch) => coerceBranch(branch))
    .filter((branch): branch is ScannerBranch => branch != null);
}

export function mapAssignmentBranches(assignments: Array<ScannerAssignmentResponse | Record<string, unknown>> | null | undefined): ScannerBranch[] {
  return (assignments || [])
    .filter((item) => {
      const raw = item as Record<string, unknown>;
      const active = raw?.['isActive'] ?? raw?.['IsActive'];
      return active !== false;
    })
    .map((item) => coerceBranch(item))
    .filter((branch): branch is ScannerBranch => branch != null);
}

function coerceBranch(raw: ScannerBranchDto | ScannerAssignmentResponse | Record<string, unknown> | null | undefined): ScannerBranch | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const record = raw as Record<string, unknown>;
  const branchId = Number(record['branchId'] ?? record['BranchId']);
  if (!Number.isFinite(branchId)) {
    return null;
  }

  const branchName = String(record['branchName'] ?? record['BranchName'] ?? '').trim();
  const companyName = String(record['companyName'] ?? record['CompanyName'] ?? '').trim();
  const companyIdRaw = record['companyId'] ?? record['CompanyId'];
  const companyId = companyIdRaw == null || companyIdRaw === '' ? undefined : Number(companyIdRaw);

  return {
    branchId,
    branchName: branchName || `فرع ${branchId}`,
    companyName,
    companyId: companyId != null && Number.isFinite(companyId) ? companyId : undefined
  };
}

function dedupeBranches(branches: ScannerBranch[]): ScannerBranch[] {
  const seen = new Set<number>();
  return branches.filter((branch) => {
    if (seen.has(branch.branchId)) {
      return false;
    }
    seen.add(branch.branchId);
    return true;
  });
}
