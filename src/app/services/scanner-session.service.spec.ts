import { ScannerSessionService, mapAssignmentBranches, mapLoginBranches } from './scanner-session.service';

describe('ScannerSessionService', () => {
  let service: ScannerSessionService;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    service = new ScannerSessionService();
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('auto-selects the only branch', () => {
    service.saveAuth({
      token: 't',
      userId: 'u1',
      email: null,
      phoneNumber: null,
      fullName: 'Cashier',
      countryId: null,
      userName: null,
      role: 'Scanner',
      points: 0,
      winsCount: 0,
      tierName: null,
      profileImageUrl: null,
      expiresAt: new Date().toISOString()
    });

    service.setBranches([{ branchId: 7, branchName: 'فرع 7', companyName: 'فورتو' }]);
    expect(service.branchId).toBe(7);
    expect(service.selectedBranch?.branchName).toBe('فرع 7');
  });

  it('maps login and assignment branches', () => {
    expect(mapLoginBranches([{ branchId: 1, branchName: 'A', companyName: 'C' }])).toEqual([
      { branchId: 1, branchName: 'A', companyName: 'C', companyId: undefined }
    ]);

    expect(mapLoginBranches([{ branchId: '9' as unknown as number, branchName: 'فرع', companyName: 'فورتو' }])).toEqual([
      { branchId: 9, branchName: 'فرع', companyName: 'فورتو', companyId: undefined }
    ]);

    expect(mapAssignmentBranches([
      {
        id: 1,
        scannerId: 'u',
        scannerName: null,
        companyId: 2,
        companyName: 'بابل',
        branchId: 3,
        branchName: 'فرع 3',
        isActive: true,
        assignedAt: '',
        assignedByUserId: null
      },
      {
        id: 2,
        scannerId: 'u',
        scannerName: null,
        companyId: 2,
        companyName: 'بابل',
        branchId: 4,
        branchName: 'فرع 4',
        isActive: false,
        assignedAt: '',
        assignedByUserId: null
      }
    ])).toEqual([
      { branchId: 3, branchName: 'فرع 3', companyName: 'بابل', companyId: 2 }
    ]);
  });
});
