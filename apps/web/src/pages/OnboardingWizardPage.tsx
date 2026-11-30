import {
  type ApplicationDetailResponse,
  type ApplicationDocumentDto,
  type AssetListItem,
  type OnboardingSettingsDto,
  formatAreaSqm,
  formatIdr,
} from '@intiva/shared';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FileUp,
  Lock,
  Search,
  Send,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge, OnboardingStatusBadge, StatusBadge } from '@/components/ui/status-badge';
import { ApiClientError, api } from '@/lib/api';
import { cn } from '@/lib/utils';

const STAGES = [
  { id: 1, label: 'Company Profile', icon: Building2 },
  { id: 2, label: 'PIC & Legal', icon: UserCheck },
  { id: 3, label: 'Space Selection', icon: Search },
  { id: 4, label: 'Required Documents', icon: FileUp },
  { id: 5, label: 'Review & Consent', icon: FileCheck2 },
] as const;

function defaultMoveInDate(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 14);
  return d.toISOString().slice(0, 10);
}

export function OnboardingWizardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const draftIdParam = searchParams.get('id');

  const [step, setStep] = useState<number>(1);
  const [applicationId, setApplicationId] = useState<string | null>(draftIdParam);
  const createdInSessionIdRef = useRef<string | null>(null);
  const [application, setApplication] = useState<ApplicationDetailResponse | null>(null);
  const [settings, setSettings] = useState<OnboardingSettingsDto | null>(null);
  const [availableSpaces, setAvailableSpaces] = useState<AssetListItem[]>([]);
  const [spaceSearch, setSpaceSearch] = useState('');

  // Stage 1: Company Profile
  const [companyName, setCompanyName] = useState('');
  const [legalEntityType, setLegalEntityType] = useState<'PT' | 'CV' | 'PERORANGAN'>('PT');
  const [businessSector, setBusinessSector] = useState('');
  const [npwp, setNpwp] = useState('');
  const [address, setAddress] = useState('');
  const [expansionPurpose, setExpansionPurpose] = useState('');

  // Stage 2: PIC & Legal
  const [picName, setPicName] = useState('');
  const [picEmail, setPicEmail] = useState('');
  const [picPhone, setPicPhone] = useState('');
  const [picTitle, setPicTitle] = useState('');
  const [desiredLeaseMonths, setDesiredLeaseMonths] = useState('12');
  const [preferredScheme, setPreferredScheme] = useState<'LUNAS' | 'TERMIN' | 'DP'>('TERMIN');
  const [requestedMoveInDate, setRequestedMoveInDate] = useState(defaultMoveInDate());

  // Stage 3: Space Selection
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [spaceNotes, setSpaceNotes] = useState('');

  // Stage 4: Documents
  const [documents, setDocuments] = useState<ApplicationDocumentDto[]>([]);
  const [selectedDocType, setSelectedDocType] = useState('NIB');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState<string | null>(null);
  const [documentNotes, setDocumentNotes] = useState('');

  // Stage 5: Review & Consent
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [additionalNotes, setAdditionalNotes] = useState('');

  const [loadingInit, setLoadingInit] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Load settings, available SPACE units, and optional existing draft
  useEffect(() => {
    if (draftIdParam && draftIdParam === createdInSessionIdRef.current) {
      return;
    }
    let active = true;
    async function init() {
      setLoadingInit(true);
      setError(null);
      try {
        const [settingsRes, assetsRes] = await Promise.all([
          api.getOnboardingSettings(),
          api.listAssets({ category: 'SPACE', status: 'AVAILABLE', pageSize: 200 }),
        ]);
        if (!active) return;
        setSettings(settingsRes.settings);
        setAvailableSpaces(assetsRes.items);

        if (draftIdParam) {
          const appRes = await api.getApplication(draftIdParam);
          if (!active) return;
          const app = appRes.application;
          setApplication(app);
          setApplicationId(app.id);
          setDocuments(app.documents);
          setSelectedAssetIds(app.requestedAssetIds);
          setConsentAccepted(Boolean(app.consentAcceptedAt));

          const s1 = app.stageData.stage1 ?? {};
          if (typeof s1.companyName === 'string') setCompanyName(s1.companyName);
          if (
            s1.legalEntityType === 'PT' ||
            s1.legalEntityType === 'CV' ||
            s1.legalEntityType === 'PERORANGAN'
          ) {
            setLegalEntityType(s1.legalEntityType);
          }
          if (typeof s1.businessSector === 'string') setBusinessSector(s1.businessSector);
          if (typeof s1.npwp === 'string') setNpwp(s1.npwp);
          if (typeof s1.address === 'string') setAddress(s1.address);
          if (typeof s1.expansionPurpose === 'string') setExpansionPurpose(s1.expansionPurpose);

          const s2 = app.stageData.stage2 ?? {};
          if (typeof s2.picName === 'string') setPicName(s2.picName);
          if (typeof s2.picEmail === 'string') setPicEmail(s2.picEmail);
          if (typeof s2.picPhone === 'string') setPicPhone(s2.picPhone);
          if (typeof s2.picTitle === 'string') setPicTitle(s2.picTitle);
          if (s2.desiredLeaseMonths !== undefined) {
            setDesiredLeaseMonths(String(s2.desiredLeaseMonths));
          }
          if (
            s2.preferredScheme === 'LUNAS' ||
            s2.preferredScheme === 'TERMIN' ||
            s2.preferredScheme === 'DP'
          ) {
            setPreferredScheme(s2.preferredScheme);
          }
          if (typeof s2.requestedMoveInDate === 'string') {
            setRequestedMoveInDate(s2.requestedMoveInDate);
          }

          const s3 = app.stageData.stage3 ?? {};
          if (typeof s3.notes === 'string') setSpaceNotes(s3.notes);

          const s4 = app.stageData.stage4 ?? {};
          if (typeof s4.notes === 'string') setDocumentNotes(s4.notes);

          const s5 = app.stageData.stage5 ?? {};
          if (typeof s5.additionalNotes === 'string') setAdditionalNotes(s5.additionalNotes);

          setStep(Math.min(5, Math.max(1, app.currentStage)));
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof ApiClientError ? err.message : 'Failed to initialize wizard');
      } finally {
        if (active) setLoadingInit(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [draftIdParam]);

  const requiredDocTypes = useMemo(() => {
    return (
      settings?.requiredDocuments[legalEntityType] ??
      ['NIB', 'AKTA_PENDIRIAN', 'NPWP', 'KTP_DIREKTUR']
    );
  }, [settings, legalEntityType]);

  useEffect(() => {
    if (requiredDocTypes.length > 0 && !requiredDocTypes.includes(selectedDocType)) {
      setSelectedDocType(requiredDocTypes[0]!);
    }
  }, [requiredDocTypes, selectedDocType]);

  const filteredSpaces = useMemo(() => {
    const q = spaceSearch.trim().toLowerCase();
    if (!q) return availableSpaces;
    return availableSpaces.filter(
      (a) =>
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.locationName.toLowerCase().includes(q) ||
        (a.buildingName?.toLowerCase().includes(q) ?? false),
    );
  }, [availableSpaces, spaceSearch]);

  const selectedSpacesList = useMemo(() => {
    const map = new Map(availableSpaces.map((a) => [a.id, a]));
    return selectedAssetIds.map((id) => map.get(id)).filter((a): a is AssetListItem => Boolean(a));
  }, [availableSpaces, selectedAssetIds]);

  const totalSelectedArea = selectedSpacesList.reduce((sum, a) => sum + (a.areaSqm ?? 0), 0);
  const monthlyEstimateIdr = selectedSpacesList.reduce((sum, a) => sum + a.basePriceIdr, 0);
  const leaseMonthsNum = Math.max(1, Number.parseInt(desiredLeaseMonths, 10) || 12);

  const ensureDraftCreated = useCallback(async (): Promise<string> => {
    if (applicationId) return applicationId;
    const res = await api.createApplication({
      currentStage: 1,
      requestedAssetIds: selectedAssetIds,
      stageData: {
        stage1: {
          companyName: companyName.trim(),
          legalEntityType,
          businessSector: businessSector.trim() || undefined,
          npwp: npwp.trim() || undefined,
          address: address.trim() || undefined,
          expansionPurpose: expansionPurpose.trim() || undefined,
        },
      },
    });
    createdInSessionIdRef.current = res.application.id;
    setApplication(res.application);
    setApplicationId(res.application.id);
    setSearchParams({ id: res.application.id }, { replace: true });
    return res.application.id;
  }, [
    applicationId,
    selectedAssetIds,
    companyName,
    legalEntityType,
    businessSector,
    npwp,
    address,
    expansionPurpose,
    setSearchParams,
  ]);

  const persistCurrentStage = async (targetStep: number): Promise<boolean> => {
    setError(null);
    setSuccessMsg(null);

    if (step === 1) {
      if (companyName.trim().length < 2) {
        setError('Company name is required (at least 2 characters).');
        return false;
      }
    } else if (step === 2) {
      if (!picName.trim() || !picEmail.trim() || picPhone.trim().length < 8) {
        setError('PIC name, valid email, and phone number (min 8 chars) are required.');
        return false;
      }
    } else if (step === 3) {
      if (selectedAssetIds.length === 0) {
        setError('Select at least one available unit to proceed.');
        return false;
      }
    }

    setSaving(true);
    try {
      const appId = await ensureDraftCreated();

      let payload: Record<string, unknown> = {};
      if (step === 1) {
        payload = {
          companyName: companyName.trim(),
          legalEntityType,
          businessSector: businessSector.trim() || undefined,
          npwp: npwp.trim() || undefined,
          address: address.trim() || undefined,
          expansionPurpose: expansionPurpose.trim() || undefined,
        };
      } else if (step === 2) {
        payload = {
          picName: picName.trim(),
          picEmail: picEmail.trim(),
          picPhone: picPhone.trim(),
          picTitle: picTitle.trim() || undefined,
          desiredLeaseMonths: leaseMonthsNum,
          preferredScheme,
          requestedMoveInDate,
        };
      } else if (step === 3) {
        payload = {
          notes: spaceNotes.trim() || undefined,
        };
      } else if (step === 4) {
        payload = {
          notes: documentNotes.trim() || undefined,
        };
      } else if (step === 5) {
        payload = {
          consentAccepted,
          additionalNotes: additionalNotes.trim() || undefined,
        };
      }

      const res = await api.updateApplicationStage(appId, {
        stage: step,
        data: payload,
        ...(step === 3 ? { requestedAssetIds: selectedAssetIds } : {}),
        ...(step === 5 ? { consentAccepted } : {}),
      });
      setApplication(res.application);
      setDocuments(res.application.documents);
      setStep(targetStep);
      return true;
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save stage progress');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setSuccessMsg(null);
    setUploadingDoc(true);
    setUploadProgressText('Requesting presigned MinIO URL...');
    try {
      const appId = await ensureDraftCreated();
      const presigned = await api.presignDocumentUpload(appId, {
        documentType: selectedDocType,
        originalFilename: file.name,
        mimeType: file.type as 'application/pdf' | 'image/jpeg' | 'image/png',
        sizeBytes: file.size,
      });

      setUploadProgressText(`Uploading ${file.name} directly to MinIO S3...`);
      const putRes = await fetch(presigned.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error(`Object storage upload failed (${putRes.status})`);
      }

      setUploadProgressText('Registering document metadata...');
      const regRes = await api.registerApplicationDocument(appId, {
        documentType: selectedDocType,
        storageKey: presigned.storageKey,
        originalFilename: file.name,
        mimeType: file.type as 'application/pdf' | 'image/jpeg' | 'image/png',
        sizeBytes: file.size,
      });

      setDocuments((prev) => [regRes.document, ...prev]);
      setSuccessMsg(`Uploaded ${file.name} (${selectedDocType}) securely to MinIO.`);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Document upload failed',
      );
    } finally {
      setUploadingDoc(false);
      setUploadProgressText(null);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    if (!applicationId) return;
    setError(null);
    try {
      await api.deleteApplicationDocument(applicationId, docId);
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete document');
    }
  };

  const handlePreviewDocument = async (docId: string) => {
    if (!applicationId) return;
    try {
      const res = await api.getDocumentDownloadUrl(applicationId, docId);
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to generate download link');
    }
  };

  const handleSubmitFinal = async () => {
    setError(null);
    if (!consentAccepted) {
      setError('You must confirm the accuracy of submitted data and accept lease terms.');
      return;
    }
    setSaving(true);
    try {
      const appId = await ensureDraftCreated();
      // Persist stage 5 encrypted payload first
      await api.updateApplicationStage(appId, {
        stage: 5,
        data: {
          consentAccepted: true,
          additionalNotes: additionalNotes.trim() || undefined,
        },
        consentAccepted: true,
      });
      await api.submitApplication(appId, {
        consentAccepted: true,
        additionalNotes: additionalNotes.trim() || undefined,
      });
      navigate(`/onboarding/${appId}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to submit application');
    } finally {
      setSaving(false);
    }
  };

  const toggleAsset = (assetId: string) => {
    setSelectedAssetIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId],
    );
  };

  if (loadingInit) {
    return (
      <div className="py-16 text-center font-mono-data text-[12px] text-[var(--text-muted)]">
        Loading onboarding workspace...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="compact">
            <Link to="/onboarding">
              <ArrowLeft className="size-3.5" />
              Queue
            </Link>
          </Button>
          <div>
            <h1 className="type-page-title">5-Stage Tenant Onboarding</h1>
            <p className="type-body mt-0.5">
              All sensitive corporate and PIC details are encrypted with AES-256-GCM before storage.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {application && <OnboardingStatusBadge status={application.status} />}
          <Badge variant="outline" className="font-mono-data">
            <Lock className="size-3" />
            Stage {step}/5
          </Badge>
        </div>
      </div>

      {/* Horizontal Swiss Stepper */}
      <Card>
        <CardContent className="p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
            {STAGES.map((st) => {
              const isCurrent = step === st.id;
              const isCompleted = step > st.id || (application?.currentStage ?? 0) > st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    if (st.id <= step) setStep(st.id);
                  }}
                  className={cn(
                    'flex items-center gap-2.5 rounded-md border px-3 py-2 text-left transition-colors',
                    isCurrent
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--bg-surface)]'
                      : isCompleted
                        ? 'border-[var(--status-available-border)] bg-[var(--status-available-bg)] text-[var(--status-available-text)] cursor-pointer'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]',
                  )}
                >
                  <span
                    className={cn(
                      'font-mono-data flex size-5 shrink-0 items-center justify-center rounded text-[11px] font-semibold',
                      isCurrent
                        ? 'bg-[var(--bg-surface)]/15 text-[var(--bg-surface)]'
                        : isCompleted
                          ? 'bg-[var(--status-available-stroke)] text-[var(--bg-surface)]'
                          : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-muted)]',
                    )}
                  >
                    {isCompleted && !isCurrent ? <Check className="size-3" /> : st.id}
                  </span>
                  <span className="truncate text-[12px] font-medium">{st.label}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-4 py-3 text-[12px] text-[var(--brand-danger-text)]"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div
          className="flex items-center gap-2 rounded-md border px-4 py-2.5 text-[12px]"
          style={{
            backgroundColor: 'var(--status-available-bg)',
            borderColor: 'var(--status-available-border)',
            color: 'var(--status-available-text)',
          }}
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Stage 1: Company Profile */}
      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle>Stage 1 · Company Profile</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="stage1-company" className="type-micro-label block">
                  Company / Legal Entity Name *
                </label>
                <Input
                  id="stage1-company"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="PT Sinar Inovasi Bandung"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="stage1-entity-type" className="type-micro-label block">
                  Legal Entity Type *
                </label>
                <Select
                  id="stage1-entity-type"
                  value={legalEntityType}
                  onChange={(e) =>
                    setLegalEntityType(e.target.value as 'PT' | 'CV' | 'PERORANGAN')
                  }
                >
                  <option value="PT">PT (Perseroan Terbatas)</option>
                  <option value="CV">CV (Commanditaire Vennootschap)</option>
                  <option value="PERORANGAN">Perorangan / Individual</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="stage1-npwp" className="type-micro-label block">
                  NPWP (Tax ID)
                </label>
                <Input
                  id="stage1-npwp"
                  value={npwp}
                  onChange={(e) => setNpwp(e.target.value)}
                  placeholder="01.234.567.8-423.000"
                  className="font-mono-data"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="stage1-sector" className="type-micro-label block">
                  Business Sector
                </label>
                <Input
                  id="stage1-sector"
                  value={businessSector}
                  onChange={(e) => setBusinessSector(e.target.value)}
                  placeholder="Software Engineering / Telecommunications"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="stage1-address" className="type-micro-label block">
                Registered Domicile Address
              </label>
              <Input
                id="stage1-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Jl. Moch. Toha No. 77, Bandung 40253"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="stage1-purpose" className="type-micro-label block">
                Operational / Space Utilization Purpose
              </label>
              <Input
                id="stage1-purpose"
                value={expansionPurpose}
                onChange={(e) => setExpansionPurpose(e.target.value)}
                placeholder="Regional R&D hub and commercial operations office"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stage 2: PIC & Legal */}
      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle>Stage 2 · Person-in-Charge (PIC) &amp; Commercial Terms</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="stage2-pic-name" className="type-micro-label block">
                  PIC Full Name *
                </label>
                <Input
                  id="stage2-pic-name"
                  value={picName}
                  onChange={(e) => setPicName(e.target.value)}
                  placeholder="Raka Pradipta"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="stage2-pic-title" className="type-micro-label block">
                  PIC Position / Title
                </label>
                <Input
                  id="stage2-pic-title"
                  value={picTitle}
                  onChange={(e) => setPicTitle(e.target.value)}
                  placeholder="Operations Director"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="stage2-pic-email" className="type-micro-label block">
                  PIC Email Address *
                </label>
                <Input
                  id="stage2-pic-email"
                  type="email"
                  value={picEmail}
                  onChange={(e) => setPicEmail(e.target.value)}
                  placeholder="raka@sinarinovasi.co.id"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="stage2-pic-phone" className="type-micro-label block">
                  PIC Phone / WhatsApp *
                </label>
                <Input
                  id="stage2-pic-phone"
                  value={picPhone}
                  onChange={(e) => setPicPhone(e.target.value)}
                  placeholder="+62-812-3400-9911"
                  className="font-mono-data"
                />
              </div>
            </div>

            <div className="border-t border-[var(--border-subtle)] pt-4">
              <div className="type-micro-label mb-3">Preferred Lease Schedule</div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <label htmlFor="stage2-months" className="type-micro-label block">
                    Lease Duration (Months)
                  </label>
                  <Input
                    id="stage2-months"
                    type="number"
                    min={1}
                    max={60}
                    value={desiredLeaseMonths}
                    onChange={(e) => setDesiredLeaseMonths(e.target.value)}
                    className="font-mono-data"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stage2-scheme" className="type-micro-label block">
                    Preferred Payment Scheme
                  </label>
                  <Select
                    id="stage2-scheme"
                    value={preferredScheme}
                    onChange={(e) =>
                      setPreferredScheme(e.target.value as 'LUNAS' | 'TERMIN' | 'DP')
                    }
                  >
                    <option value="LUNAS">LUNAS (Full Upfront)</option>
                    <option value="TERMIN">TERMIN (Installments)</option>
                    <option value="DP">DP (Down Payment + Balance)</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="stage2-movein" className="type-micro-label block">
                    Target Move-In Date
                  </label>
                  <Input
                    id="stage2-movein"
                    type="date"
                    value={requestedMoveInDate}
                    onChange={(e) => setRequestedMoveInDate(e.target.value)}
                    className="font-mono-data"
                  />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stage 3: Space Selection */}
      {step === 3 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle>Stage 3 · Available Spaces ({availableSpaces.length})</CardTitle>
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  value={spaceSearch}
                  onChange={(e) => setSpaceSearch(e.target.value)}
                  placeholder="Filter by code or floor..."
                  className="h-8 pl-8 text-[12px]"
                />
              </div>
            </CardHeader>
            <CardContent className="max-h-[440px] space-y-2 overflow-y-auto">
              {filteredSpaces.length === 0 ? (
                <div className="py-8 text-center text-[12px] text-[var(--text-muted)]">
                  No available spaces match your filter.
                </div>
              ) : (
                filteredSpaces.map((unit) => {
                  const checked = selectedAssetIds.includes(unit.id);
                  return (
                    <button
                      key={unit.id}
                      type="button"
                      onClick={() => toggleAsset(unit.id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                        checked
                          ? 'border-[var(--brand-accent)] bg-[var(--status-occupied-bg)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)]',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
                            {unit.code}
                          </span>
                          <StatusBadge status={unit.displayStatus} />
                        </div>
                        <div className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                          {unit.name} · {unit.buildingName ?? unit.locationName} ({unit.locationCode})
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono-data text-[12px] font-semibold text-[var(--text-primary)]">
                          {formatIdr(unit.basePriceIdr)}/mo
                        </div>
                        <div className="font-mono-data text-[11px] text-[var(--text-muted)]">
                          {formatAreaSqm(unit.areaSqm)}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Selection Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                <div className="flex justify-between text-[12px]">
                  <span className="text-[var(--text-muted)]">Selected Units</span>
                  <span className="font-mono-data font-semibold text-[var(--text-primary)]">
                    {selectedSpacesList.length}
                  </span>
                </div>
                <div className="flex justify-between text-[12px]">
                  <span className="text-[var(--text-muted)]">Total Area</span>
                  <span className="font-mono-data font-semibold text-[var(--text-primary)]">
                    {formatAreaSqm(totalSelectedArea)}
                  </span>
                </div>
                <div className="flex justify-between text-[12px]">
                  <span className="text-[var(--text-muted)]">Est. Monthly Base</span>
                  <span className="font-mono-data font-semibold text-[var(--text-primary)]">
                    {formatIdr(monthlyEstimateIdr)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 text-[12px]">
                  <span className="text-[var(--text-muted)]">
                    Est. {leaseMonthsNum}-Month Total
                  </span>
                  <span className="font-mono-data font-semibold text-[var(--brand-accent)]">
                    {formatIdr(monthlyEstimateIdr * leaseMonthsNum)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="stage3-notes" className="type-micro-label block">
                  Space Fit-Out / Allocation Notes
                </label>
                <Input
                  id="stage3-notes"
                  value={spaceNotes}
                  onChange={(e) => setSpaceNotes(e.target.value)}
                  placeholder="Requesting fiber drop & 24/7 access card"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Stage 4: Required Documents (Real MinIO Presigned Upload) */}
      {step === 4 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Stage 4 · Upload Legal Documents (MinIO Presigned S3)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="doc-type-select" className="type-micro-label block">
                    Document Category ({legalEntityType})
                  </label>
                  <Select
                    id="doc-type-select"
                    value={selectedDocType}
                    onChange={(e) => setSelectedDocType(e.target.value)}
                  >
                    {requiredDocTypes.map((docType) => (
                      <option key={docType} value={docType}>
                        {docType.replace(/_/g, ' ')}
                      </option>
                    ))}
                    <option value="OTHER_SUPPORTING">Other Supporting Document</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="doc-file-input" className="type-micro-label block">
                    Select PDF, JPG, or PNG (Max 10 MB)
                  </label>
                  <Input
                    id="doc-file-input"
                    type="file"
                    accept="application/pdf,image/jpeg,image/png"
                    disabled={uploadingDoc}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      void handleFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              {uploadProgressText && (
                <div className="font-mono-data rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                  {uploadProgressText}
                </div>
              )}

              {/* Uploaded documents list */}
              <div className="space-y-2 pt-2">
                <div className="type-micro-label">Uploaded Documents ({documents.length})</div>
                {documents.length === 0 ? (
                  <div className="rounded-md border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] py-8 text-center text-[12px] text-[var(--text-muted)]">
                    No documents uploaded yet. Choose a category and upload PDF/JPEG/PNG files above.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-subtle)]">
                    {documents.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <Badge variant="neutral" className="font-mono-data text-[10px]">
                              {doc.documentType}
                            </Badge>
                            <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                              {doc.originalFilename}
                            </span>
                          </div>
                          <div className="font-mono-data mt-0.5 text-[10px] text-[var(--text-muted)]">
                            {doc.mimeType} · {(doc.sizeBytes / 1024).toFixed(1)} KB
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <OnboardingStatusBadge status={doc.verificationStatus} />
                          <Button
                            type="button"
                            variant="outline"
                            size="compactIcon"
                            onClick={() => void handlePreviewDocument(doc.id)}
                            title="Preview / Download"
                          >
                            <ExternalLink className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="compactIcon"
                            onClick={() => void handleDeleteDocument(doc.id)}
                            title="Delete document"
                          >
                            <Trash2 className="size-3.5 text-[var(--brand-danger)]" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Required Checklist ({legalEntityType})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2">
                {requiredDocTypes.map((reqType) => {
                  const uploaded = documents.some((d) => d.documentType === reqType);
                  return (
                    <div
                      key={reqType}
                      className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[12px]"
                    >
                      <span className="font-mono-data text-[11px] font-medium text-[var(--text-primary)]">
                        {reqType}
                      </span>
                      {uploaded ? (
                        <OnboardingStatusBadge status="VALID" label="Uploaded" />
                      ) : (
                        <Badge variant="outline">Pending</Badge>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="space-y-1.5 pt-2">
                <label htmlFor="stage4-notes" className="type-micro-label block">
                  Document Notes (Optional)
                </label>
                <Input
                  id="stage4-notes"
                  value={documentNotes}
                  onChange={(e) => setDocumentNotes(e.target.value)}
                  placeholder="Optional clarification for legal reviewer"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Stage 5: Review & Consent */}
      {step === 5 && (
        <Card>
          <CardHeader>
            <CardTitle>Stage 5 · Final Review &amp; Legal Consent</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                <div className="type-micro-label mb-2">1. Company Profile</div>
                <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                  {companyName || '—'}
                </div>
                <div className="mt-1 space-y-0.5 text-[12px] text-[var(--text-secondary)]">
                  <div>Entity: {legalEntityType}</div>
                  <div className="font-mono-data">NPWP: {npwp || '—'}</div>
                  <div>{address || '—'}</div>
                </div>
              </div>

              <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                <div className="type-micro-label mb-2">2. PIC &amp; Commercial Terms</div>
                <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                  {picName || '—'}
                </div>
                <div className="mt-1 space-y-0.5 text-[12px] text-[var(--text-secondary)]">
                  <div>{picEmail || '—'}</div>
                  <div className="font-mono-data">{picPhone || '—'}</div>
                  <div className="font-mono-data">
                    {leaseMonthsNum} mo · {preferredScheme} · Move-in {requestedMoveInDate}
                  </div>
                </div>
              </div>

              <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                <div className="type-micro-label mb-2">3 &amp; 4. Spaces &amp; Documents</div>
                <div className="font-mono-data text-[13px] font-semibold text-[var(--text-primary)]">
                  {selectedSpacesList.length} Unit(s) · {formatAreaSqm(totalSelectedArea)}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {selectedSpacesList.map((u) => (
                    <Badge key={u.id} variant="neutral" className="font-mono-data text-[10px]">
                      {u.code}
                    </Badge>
                  ))}
                </div>
                <div className="font-mono-data mt-2 text-[11px] text-[var(--text-muted)]">
                  {documents.length} document(s) attached
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="stage5-notes" className="type-micro-label block">
                Additional Remarks for Leasing Team
              </label>
              <Input
                id="stage5-notes"
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="Any special handover or billing preferences"
              />
            </div>

            <label className="flex items-start gap-3 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-3.5 cursor-pointer">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 size-4 accent-[var(--brand-primary)]"
              />
              <span className="text-[12px] leading-5 text-[var(--text-primary)]">
                I certify that all corporate, PIC, and legal document records provided are accurate
                and authorize PT INTI asset management to verify documents and prepare a commercial
                lease agreement. Sensitive payload fields remain AES-256-GCM encrypted at rest.
              </span>
            </label>
          </CardContent>
        </Card>
      )}

      {/* Footer Navigation */}
      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
        <Button
          type="button"
          variant="outline"
          disabled={step === 1 || saving}
          onClick={() => setStep((s) => Math.max(1, s - 1))}
        >
          <ArrowLeft className="size-4" />
          Previous Stage
        </Button>

        <div className="flex items-center gap-2">
          {step < 5 ? (
            <Button
              type="button"
              disabled={saving || uploadingDoc}
              onClick={() => void persistCurrentStage(step + 1)}
            >
              {saving ? 'Encrypting & Saving...' : 'Save & Continue'}
              <ArrowRight className="size-4" />
            </Button>
          ) : (
            <Button
              type="button"
              disabled={saving || !consentAccepted}
              onClick={() => void handleSubmitFinal()}
            >
              <Send className="size-4" />
              {saving ? 'Submitting Inquiry...' : 'Submit Onboarding Application'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
