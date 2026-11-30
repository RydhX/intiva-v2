import {
  type ApplicationDetailResponse,
  type ApplicationDocumentDto,
  formatAreaSqm,
  formatDateShort,
  formatIdr,
} from '@intiva/shared';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSignature,
  FileUp,
  Lock,
  PauseCircle,
  PlayCircle,
  Trash2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  Badge,
  CommercialStatusBadge,
  OnboardingStatusBadge,
  StatusBadge,
} from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { ApiClientError, api } from '@/lib/api';

function strVal(obj: Record<string, unknown> | undefined, key: string): string {
  const v = obj?.[key];
  if (typeof v === 'string' && v.trim().length > 0) return v;
  if (typeof v === 'number') return String(v);
  return '—';
}

export function OnboardingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canUpload = user?.role === 'admin' || user?.role === 'client';

  const [app, setApp] = useState<ApplicationDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Document revision inline prompt
  const [revisingDocId, setRevisingDocId] = useState<string | null>(null);
  const [revisionNote, setRevisionNote] = useState('');
  const [verifyingDocId, setVerifyingDocId] = useState<string | null>(null);

  // Quick upload additional doc
  const [uploadDocType, setUploadDocType] = useState('NIB');
  const [uploading, setUploading] = useState(false);

  // Admin review panel (Pause / Reject / Cancel)
  const [reviewAction, setReviewAction] = useState<'PAUSED' | 'REJECTED' | 'CANCELLED' | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');

  // Admin Prepare Contract form
  const [showPrepareForm, setShowPrepareForm] = useState(false);
  const [prepScheme, setPrepScheme] = useState<'LUNAS' | 'TERMIN' | 'DP'>('TERMIN');
  const [prepInstallments, setPrepInstallments] = useState('4');
  const [prepDpPercent, setPrepDpPercent] = useState('0');
  const [prepStartDate, setPrepStartDate] = useState('');
  const [prepEndDate, setPrepEndDate] = useState('');
  const [prepTotalIdr, setPrepTotalIdr] = useState('');

  const [acting, setActing] = useState(false);

  const loadApplication = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getApplication(id);
      const loaded = res.application;
      setApp(loaded);

      // Seed prepare contract defaults from stage2 + requested assets
      const s2 = loaded.stageData.stage2 ?? {};
      const months = Number(s2.desiredLeaseMonths) || 12;
      const moveIn =
        typeof s2.requestedMoveInDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s2.requestedMoveInDate)
          ? s2.requestedMoveInDate
          : new Date().toISOString().slice(0, 10);
      const endD = new Date(`${moveIn}T00:00:00Z`);
      endD.setUTCMonth(endD.getUTCMonth() + months);

      const prefScheme =
        s2.preferredScheme === 'LUNAS' ||
        s2.preferredScheme === 'TERMIN' ||
        s2.preferredScheme === 'DP'
          ? s2.preferredScheme
          : 'TERMIN';
      setPrepScheme(prefScheme);
      setPrepInstallments(prefScheme === 'LUNAS' ? '1' : prefScheme === 'TERMIN' ? '4' : '3');
      setPrepDpPercent(prefScheme === 'DP' ? '30' : '0');
      setPrepStartDate(moveIn);
      setPrepEndDate(endD.toISOString().slice(0, 10));

      const estTotal = loaded.requestedAssets.reduce(
        (sum, a) => sum + Math.max(1_000_000, a.basePriceIdr * months),
        0,
      );
      setPrepTotalIdr(String(estTotal));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load onboarding record');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadApplication();
  }, [loadApplication]);

  const handleDownloadDoc = async (doc: ApplicationDocumentDto) => {
    if (!id) return;
    setError(null);
    try {
      const res = await api.getDocumentDownloadUrl(id, doc.id);
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to generate presigned URL');
    }
  };

  const handleVerifyDoc = async (
    docId: string,
    status: 'VALID' | 'REVISION_REQUIRED',
    notes?: string,
  ) => {
    if (!id) return;
    setVerifyingDocId(docId);
    setError(null);
    setBanner(null);
    try {
      await api.verifyApplicationDocument(id, docId, {
        verificationStatus: status,
        reviewerNotes: notes?.trim() || null,
      });
      setRevisingDocId(null);
      setRevisionNote('');
      setBanner(
        status === 'VALID'
          ? 'Document marked as VALID and logged to audit trail.'
          : 'Revision requested on document with reviewer notes.',
      );
      await loadApplication();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Document verification failed');
    } finally {
      setVerifyingDocId(null);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    if (!id) return;
    setError(null);
    try {
      await api.deleteApplicationDocument(id, docId);
      setBanner('Document removed from MinIO storage and database.');
      await loadApplication();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete document');
    }
  };

  const handleQuickUpload = async (file: File | null) => {
    if (!file || !id) return;
    setUploading(true);
    setError(null);
    setBanner(null);
    try {
      const presigned = await api.presignDocumentUpload(id, {
        documentType: uploadDocType,
        originalFilename: file.name,
        mimeType: file.type as 'application/pdf' | 'image/jpeg' | 'image/png',
        sizeBytes: file.size,
      });
      const putRes = await fetch(presigned.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error(`MinIO PUT upload failed (${putRes.status})`);
      }
      await api.registerApplicationDocument(id, {
        documentType: uploadDocType,
        storageKey: presigned.storageKey,
        originalFilename: file.name,
        mimeType: file.type as 'application/pdf' | 'image/jpeg' | 'image/png',
        sizeBytes: file.size,
      });
      setBanner(`Uploaded ${file.name} securely via MinIO presigned URL.`);
      await loadApplication();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Upload failed',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleReviewSubmit = async () => {
    if (!id || !reviewAction) return;
    setActing(true);
    setError(null);
    setBanner(null);
    try {
      await api.reviewApplication(id, {
        status: reviewAction,
        reviewNotes: reviewNotes.trim(),
      });
      setReviewAction(null);
      setReviewNotes('');
      setBanner(`Application transitioned to ${reviewAction}.`);
      await loadApplication();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update application status');
    } finally {
      setActing(false);
    }
  };

  const handlePrepareContract = async () => {
    if (!id) return;
    setActing(true);
    setError(null);
    setBanner(null);
    try {
      const res = await api.prepareContractFromApplication(id, {
        startDate: prepStartDate || undefined,
        endDate: prepEndDate || undefined,
        scheme: prepScheme,
        installmentCount: Number.parseInt(prepInstallments, 10) || 1,
        dpPercentage: Number.parseFloat(prepDpPercent) || 0,
        totalValueIdr: Number.parseInt(prepTotalIdr, 10) || undefined,
      });
      setShowPrepareForm(false);
      setBanner(
        `Draft contract ${res.contract.contractNumber} prepared. Status is now CONTRACT_PENDING_SIGNATURE.`,
      );
      await loadApplication();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to prepare contract');
    } finally {
      setActing(false);
    }
  };

  const handleActivateApplication = async () => {
    if (!id) return;
    setActing(true);
    setError(null);
    setBanner(null);
    try {
      const res = await api.activateApplication(id);
      setBanner(
        `Application activated! Contract ${res.contract.contractNumber} is ACTIVE, rooms are locked OCCUPIED, and ${res.generatedInvoiceCount} exact-IDR invoice(s) generated.`,
      );
      await loadApplication();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to activate contract');
    } finally {
      setActing(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 text-center font-mono-data text-[12px] text-[var(--text-muted)]">
        Decrypting onboarding application...
      </div>
    );
  }

  if (!app) {
    return (
      <div className="space-y-4">
        <Button asChild variant="outline" size="compact">
          <Link to="/onboarding">
            <ArrowLeft className="size-3.5" />
            Back to Queue
          </Link>
        </Button>
        <div className="rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] p-4 text-[13px] text-[var(--brand-danger-text)]">
          {error ?? 'Onboarding application not found.'}
        </div>
      </div>
    );
  }

  const s1 = app.stageData.stage1;
  const s2 = app.stageData.stage2;
  const s3 = app.stageData.stage3;
  const s5 = app.stageData.stage5;

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Button asChild variant="outline" size="compact" className="mt-0.5">
            <Link to="/onboarding">
              <ArrowLeft className="size-3.5" />
              Queue
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="type-page-title">
                {app.companyName ?? 'Untitled Onboarding Application'}
              </h1>
              <OnboardingStatusBadge status={app.status} />
              <Badge variant="outline" className="font-mono-data">
                <Lock className="size-3" />
                Decrypted in API
              </Badge>
            </div>
            <div className="font-mono-data mt-1 text-[11px] text-[var(--text-muted)]">
              ID: {app.id} · Stage {app.currentStage}/5 · Created {formatDateShort(app.createdAt)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(app.status === 'DRAFT' || app.status === 'PAUSED') && canUpload && (
            <Button asChild variant="outline">
              <Link to={`/onboarding/new?id=${app.id}`}>
                <Wrench className="size-4" />
                Resume Wizard
              </Link>
            </Button>
          )}
          {app.contractId && (
            <Button asChild variant="outline">
              <a
                href={api.getContractPdfUrl(app.contractId)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Download className="size-4" />
                Contract PDF
              </a>
            </Button>
          )}
          {isAdmin && app.status === 'INQUIRY' && (
            <>
              <Button type="button" onClick={() => setShowPrepareForm((v) => !v)}>
                <FileSignature className="size-4" />
                Prepare Contract
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setReviewAction('PAUSED')}
              >
                <PauseCircle className="size-4" />
                Pause
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => setReviewAction('REJECTED')}
              >
                <XCircle className="size-4" />
                Reject
              </Button>
            </>
          )}
          {isAdmin && app.status === 'CONTRACT_PENDING_SIGNATURE' && (
            <>
              <Button
                type="button"
                disabled={acting}
                onClick={() => void handleActivateApplication()}
              >
                <PlayCircle className="size-4" />
                {acting ? 'Activating...' : 'Activate Contract & Lock Units'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setReviewAction('PAUSED')}
              >
                <PauseCircle className="size-4" />
                Pause
              </Button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[var(--brand-danger-border)] bg-[var(--brand-danger-surface)] px-4 py-3 text-[12px] text-[var(--brand-danger-text)]"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div
          className="flex items-center gap-2 rounded-md border px-4 py-3 text-[12px]"
          style={{
            backgroundColor: 'var(--status-available-bg)',
            borderColor: 'var(--status-available-border)',
            color: 'var(--status-available-text)',
          }}
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      {app.reviewNotes && (
        <div
          className="rounded-md border px-4 py-3 text-[12px]"
          style={{
            backgroundColor: 'var(--status-expiring-bg)',
            borderColor: 'var(--status-expiring-border)',
            color: 'var(--status-expiring-text)',
          }}
        >
          <div className="type-micro-label mb-1">Admin Review Notes</div>
          <div>{app.reviewNotes}</div>
        </div>
      )}

      {/* Admin Prepare Contract Panel */}
      {isAdmin && showPrepareForm && app.status === 'INQUIRY' && (
        <Card className="border-[var(--brand-accent)]">
          <CardHeader>
            <CardTitle>Prepare Commercial Draft Contract (INQUIRY → CONTRACT_PENDING_SIGNATURE)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1.5">
                <label className="type-micro-label block">Start Date</label>
                <Input
                  type="date"
                  value={prepStartDate}
                  onChange={(e) => setPrepStartDate(e.target.value)}
                  className="font-mono-data"
                />
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block">End Date</label>
                <Input
                  type="date"
                  value={prepEndDate}
                  onChange={(e) => setPrepEndDate(e.target.value)}
                  className="font-mono-data"
                />
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block">Total Contract Value (IDR)</label>
                <Input
                  type="number"
                  value={prepTotalIdr}
                  onChange={(e) => setPrepTotalIdr(e.target.value)}
                  className="font-mono-data"
                />
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block">Payment Scheme</label>
                <Select
                  value={prepScheme}
                  onChange={(e) => {
                    const next = e.target.value as 'LUNAS' | 'TERMIN' | 'DP';
                    setPrepScheme(next);
                    if (next === 'LUNAS') {
                      setPrepInstallments('1');
                      setPrepDpPercent('0');
                    } else if (next === 'TERMIN') {
                      setPrepInstallments('4');
                      setPrepDpPercent('0');
                    } else {
                      setPrepInstallments('3');
                      setPrepDpPercent('30');
                    }
                  }}
                >
                  <option value="LUNAS">LUNAS (1x Full Payment)</option>
                  <option value="TERMIN">TERMIN (2–24 Installments)</option>
                  <option value="DP">DP (Down Payment + Installments)</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block">Installment Count</label>
                <Input
                  type="number"
                  min={prepScheme === 'TERMIN' ? 2 : 1}
                  max={prepScheme === 'LUNAS' ? 1 : 24}
                  disabled={prepScheme === 'LUNAS'}
                  value={prepInstallments}
                  onChange={(e) => setPrepInstallments(e.target.value)}
                  className="font-mono-data"
                />
              </div>
              <div className="space-y-1.5">
                <label className="type-micro-label block">DP Percentage (%)</label>
                <Input
                  type="number"
                  min={0}
                  max={99}
                  disabled={prepScheme !== 'DP'}
                  value={prepDpPercent}
                  onChange={(e) => setPrepDpPercent(e.target.value)}
                  className="font-mono-data"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowPrepareForm(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={acting}
                onClick={() => void handlePrepareContract()}
              >
                {acting ? 'Preparing Contract...' : 'Confirm & Create Draft Contract'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Admin Pause / Reject Form */}
      {isAdmin && reviewAction && (
        <Card className="border-[var(--brand-danger-border)]">
          <CardHeader>
            <CardTitle>Confirm Application {reviewAction}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <label className="type-micro-label block">Review Notes (Required)</label>
              <Input
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Explain reason or required revisions for the applicant..."
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setReviewAction(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant={reviewAction === 'REJECTED' ? 'destructive' : 'default'}
                disabled={acting || reviewNotes.trim().length < 3}
                onClick={() => void handleReviewSubmit()}
              >
                {acting ? 'Saving...' : `Mark ${reviewAction}`}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Linked Commercial Summary when contract prepared or active */}
      {(app.tenantId || app.contractId) && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <div className="type-micro-label">Linked Tenant</div>
                <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-primary)]">
                  {app.tenantName ?? '—'}
                </div>
              </div>
              {app.contractNumber && (
                <div>
                  <div className="type-micro-label">Prepared Contract</div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="font-mono-data text-[13px] font-semibold text-[var(--text-primary)]">
                      {app.contractNumber}
                    </span>
                    {app.contractStatus && <CommercialStatusBadge status={app.contractStatus} />}
                  </div>
                </div>
              )}
            </div>
            {app.contractId && (
              <div className="flex items-center gap-2">
                <Button asChild variant="outline" size="compact">
                  <Link to={`/contracts?contractId=${app.contractId}`}>View Contract</Link>
                </Button>
                {app.status === 'ACTIVE' && (
                  <Button asChild variant="outline" size="compact">
                    <Link to="/billing">View Generated Invoices</Link>
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Decrypted Stage Details */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Stage 1 · Decrypted Company Profile</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-[12px]">
            <div>
              <div className="type-micro-label">Company Name</div>
              <div className="mt-0.5 font-medium text-[var(--text-primary)]">
                {strVal(s1, 'companyName')}
              </div>
            </div>
            <div>
              <div className="type-micro-label">Legal Entity</div>
              <div className="font-mono-data mt-0.5 text-[var(--text-primary)]">
                {strVal(s1, 'legalEntityType')}
              </div>
            </div>
            <div>
              <div className="type-micro-label">NPWP</div>
              <div className="font-mono-data mt-0.5 text-[var(--text-primary)]">
                {strVal(s1, 'npwp')}
              </div>
            </div>
            <div>
              <div className="type-micro-label">Business Sector</div>
              <div className="mt-0.5 text-[var(--text-secondary)]">
                {strVal(s1, 'businessSector')}
              </div>
            </div>
            <div className="col-span-2">
              <div className="type-micro-label">Domicile Address</div>
              <div className="mt-0.5 text-[var(--text-secondary)]">{strVal(s1, 'address')}</div>
            </div>
            <div className="col-span-2">
              <div className="type-micro-label">Expansion / Purpose</div>
              <div className="mt-0.5 text-[var(--text-secondary)]">
                {strVal(s1, 'expansionPurpose')}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Stage 2 &amp; 5 · PIC, Terms &amp; Consent</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-[12px]">
            <div>
              <div className="type-micro-label">PIC Name</div>
              <div className="mt-0.5 font-medium text-[var(--text-primary)]">
                {strVal(s2, 'picName')}
              </div>
            </div>
            <div>
              <div className="type-micro-label">PIC Title</div>
              <div className="mt-0.5 text-[var(--text-secondary)]">{strVal(s2, 'picTitle')}</div>
            </div>
            <div>
              <div className="type-micro-label">PIC Email</div>
              <div className="font-mono-data mt-0.5 text-[var(--text-primary)]">
                {strVal(s2, 'picEmail')}
              </div>
            </div>
            <div>
              <div className="type-micro-label">PIC Phone</div>
              <div className="font-mono-data mt-0.5 text-[var(--text-primary)]">
                {strVal(s2, 'picPhone')}
              </div>
            </div>
            <div>
              <div className="type-micro-label">Lease Terms</div>
              <div className="font-mono-data mt-0.5 text-[var(--text-primary)]">
                {strVal(s2, 'desiredLeaseMonths')} mo · {strVal(s2, 'preferredScheme')}
              </div>
            </div>
            <div>
              <div className="type-micro-label">Move-In Target</div>
              <div className="font-mono-data mt-0.5 text-[var(--text-primary)]">
                {strVal(s2, 'requestedMoveInDate')}
              </div>
            </div>
            <div className="col-span-2 border-t border-[var(--border-subtle)] pt-2">
              <div className="type-micro-label">Consent &amp; Remarks</div>
              <div className="mt-0.5 text-[var(--text-secondary)]">
                {app.consentAcceptedAt
                  ? `Consent accepted on ${formatDateShort(app.consentAcceptedAt)}`
                  : 'Consent not yet confirmed'}
                {s5?.additionalNotes ? ` · ${String(s5.additionalNotes)}` : ''}
                {s3?.notes ? ` · Space note: ${String(s3.notes)}` : ''}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Stage 3: Requested Spaces */}
      <Card>
        <CardHeader>
          <CardTitle>Stage 3 · Requested Spatial Units ({app.requestedAssets.length})</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Unit Code</TableHead>
                <TableHead>Name &amp; Floor</TableHead>
                <TableHead>Area</TableHead>
                <TableHead>Base Monthly Rate</TableHead>
                <TableHead>Live Unit Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {app.requestedAssets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-[var(--text-muted)]">
                    No spatial units selected yet.
                  </TableCell>
                </TableRow>
              ) : (
                app.requestedAssets.map((unit) => (
                  <TableRow key={unit.id}>
                    <TableCell className="font-mono-data font-semibold text-[var(--text-primary)]">
                      {unit.code}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-[var(--text-primary)]">{unit.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {unit.buildingName ? `${unit.buildingName} · ` : ''}
                        {unit.locationName}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono-data">{formatAreaSqm(unit.areaSqm)}</TableCell>
                    <TableCell className="font-mono-data">{formatIdr(unit.basePriceIdr)}</TableCell>
                    <TableCell>
                      <StatusBadge status={unit.status} />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Stage 4: Document Verification Panel */}
      <Card>
        <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
          <CardTitle>Stage 4 · Document Verification Panel ({app.documents.length})</CardTitle>
          {canUpload && app.status !== 'ACTIVE' && app.status !== 'REJECTED' && (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={uploadDocType}
                onChange={(e) => setUploadDocType(e.target.value)}
                className="h-8 w-40 text-[12px]"
              >
                <option value="NIB">NIB</option>
                <option value="AKTA_PENDIRIAN">AKTA PENDIRIAN</option>
                <option value="NPWP">NPWP</option>
                <option value="KTP_DIREKTUR">KTP DIREKTUR</option>
                <option value="OTHER_SUPPORTING">OTHER</option>
              </Select>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]">
                <FileUp className="size-3.5" />
                <span>{uploading ? 'Uploading...' : 'Upload File'}</span>
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  disabled={uploading}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    void handleQuickUpload(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {app.documents.length === 0 ? (
            <div className="rounded-md border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] py-8 text-center text-[12px] text-[var(--text-muted)]">
              No supporting documents uploaded for this application.
            </div>
          ) : (
            app.documents.map((doc) => (
              <div
                key={doc.id}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="neutral" className="font-mono-data text-[10px]">
                        {doc.documentType}
                      </Badge>
                      <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                        {doc.originalFilename}
                      </span>
                      <OnboardingStatusBadge status={doc.verificationStatus} />
                    </div>
                    <div className="font-mono-data mt-1 text-[11px] text-[var(--text-muted)]">
                      {doc.mimeType} · {(doc.sizeBytes / 1024).toFixed(1)} KB · Uploaded by{' '}
                      {doc.uploadedByName ?? 'User'} on {formatDateShort(doc.createdAt)}
                    </div>
                    {doc.reviewerNotes && (
                      <div className="mt-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                        <span className="font-medium text-[var(--text-primary)]">
                          Reviewer Note:
                        </span>{' '}
                        {doc.reviewerNotes}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="compact"
                      onClick={() => void handleDownloadDoc(doc)}
                    >
                      <ExternalLink className="size-3.5" />
                      Preview / Download
                    </Button>

                    {isAdmin && (
                      <>
                        <Button
                          type="button"
                          size="compact"
                          disabled={
                            verifyingDocId === doc.id || doc.verificationStatus === 'VALID'
                          }
                          onClick={() => void handleVerifyDoc(doc.id, 'VALID')}
                        >
                          <CheckCircle2 className="size-3.5" />
                          Mark Valid
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="compact"
                          disabled={verifyingDocId === doc.id}
                          onClick={() => {
                            setRevisingDocId(revisingDocId === doc.id ? null : doc.id);
                            setRevisionNote(doc.reviewerNotes ?? '');
                          }}
                        >
                          Request Revision
                        </Button>
                      </>
                    )}

                    {canUpload && app.status !== 'ACTIVE' && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="compactIcon"
                        onClick={() => void handleDeleteDoc(doc.id)}
                        title="Delete document"
                      >
                        <Trash2 className="size-3.5 text-[var(--brand-danger)]" />
                      </Button>
                    )}
                  </div>
                </div>

                {isAdmin && revisingDocId === doc.id && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                    <Input
                      value={revisionNote}
                      onChange={(e) => setRevisionNote(e.target.value)}
                      placeholder="Specify required correction (e.g., scan blurry, expired NIB)..."
                      className="h-8 flex-1 text-[12px]"
                    />
                    <Button
                      type="button"
                      variant="destructive"
                      size="compact"
                      disabled={verifyingDocId === doc.id || revisionNote.trim().length < 3}
                      onClick={() =>
                        void handleVerifyDoc(doc.id, 'REVISION_REQUIRED', revisionNote)
                      }
                    >
                      Send Revision Request
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
