import { Label } from './components/ui/label'
import { useEffect, useState } from 'react'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'
import { Checkbox } from './components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './components/ui/select'
import { getRetailers, type ApiRetailer } from './api/retailers'
import { apiUrl } from './api/client'
const MAX_FILE_BYTES = 25 * 1024 * 1024

type ImportResult = {
  created_products: number
  matched_products: number
  created_offers: number
  updated_offers: number
  price_records: number
  deactivated_offers: number
  processed_records: number
  merchant_id: string
  merchant_name: string
  is_delta: boolean
}

type PreviewResult = {
  merchant_id: string
  merchant_name: string
  generated_at: string
  retailer_name: string
  is_delta: boolean
  record_count: number
  records_with_price: number
  records_with_upc: number
  records_with_mpn: number
  currencies: Record<string, number>
  sample_products: string[]
}

type Props = {
  adminToken: string
  onImported: () => void
}

export default function RakutenFeedImport({ adminToken, onImported }: Props) {
  const [retailers, setRetailers] = useState<ApiRetailer[]>([])
  const [retailerId, setRetailerId] = useState('')
  const [expectedMerchantId, setExpectedMerchantId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [isDelta, setIsDelta] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)
  const [preview, setPreview] = useState<PreviewResult | null>(null)

  useEffect(() => {
    getRetailers()
      .then((items) => {
        setRetailers(items)
        const [onlyRetailer] = items
        if (items.length === 1 && onlyRetailer) setRetailerId(String(onlyRetailer.id))
      })
      .catch(() => setError('Unable to load retailers.'))
  }, [])

  async function handlePreview() {
    if (!file || !retailerId || !expectedMerchantId.trim()) return
    setLoading(true)
    setError('')
    setPreview(null)
    try {
      const query = new URLSearchParams({
        retailer_id: retailerId,
        expected_merchant_id: expectedMerchantId.trim(),
        is_delta: String(isDelta),
      })
      const response = await fetch(
        apiUrl(`/api/admin/imports/rakuten/preview?${query.toString()}`),
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${adminToken}`,
            'Content-Type': 'application/octet-stream',
          },
          body: file,
        },
      )
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.detail || 'Feed preview failed.')
      setPreview(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Feed preview failed.')
    } finally {
      setLoading(false)
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file || !retailerId || !expectedMerchantId.trim()) return

    setLoading(true)
    setError('')
    setResult(null)

    try {
      const query = new URLSearchParams({
        retailer_id: retailerId,
        expected_merchant_id: expectedMerchantId.trim(),
        is_delta: String(isDelta),
      })
      const response = await fetch(apiUrl(`/api/admin/imports/rakuten?${query.toString()}`), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/octet-stream',
        },
        body: file,
      })

      const data = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(data?.detail || 'The feed import failed.')
      }

      setResult(data as ImportResult)
      setFile(null)
      const input = document.getElementById('rakuten-feed-file') as HTMLInputElement | null
      if (input) input.value = ''
      onImported()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The feed import failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="border-border/80 bg-card rounded-xl border p-5 shadow-sm">
      <h3 className="text-base font-semibold tracking-tight">Rakuten product feed import</h3>
      <p className="mt-1 text-sm text-(--muted)">
        Upload an approved advertiser's TXT or gzip feed. Imports are validated and saved as one
        database transaction.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <Label className="block text-sm font-medium">
          Worthly retailer
          <Select
            value={retailerId || null}
            onValueChange={(value: string | null) => {
              setRetailerId(value ?? '')
              setPreview(null)
            }}
            required
          >
            <SelectTrigger
              aria-label="Worthly retailer"
              className="border-input bg-background mt-2 w-full rounded-lg border px-3 py-2.5"
            >
              <SelectValue placeholder="Select the retailer represented by this feed" />
            </SelectTrigger>
            <SelectContent>
              {retailers.map((retailer) => (
                <SelectItem key={retailer.id} value={String(retailer.id)}>
                  {retailer.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Label>

        <Label className="block text-sm font-medium">
          Confirm Rakuten advertiser ID
          <Input
            required
            value={expectedMerchantId}
            onChange={(event) => {
              setExpectedMerchantId(event.target.value)
              setPreview(null)
            }}
            placeholder="Enter the advertiser MID shown in the feed"
            className="border-input bg-background mt-2 w-full rounded-lg border px-3 py-2.5"
          />
          <span className="mt-1 block text-xs text-(--muted)">
            The backend checks this against the advertiser ID inside the uploaded feed before
            importing anything.
          </span>
        </Label>

        <Label className="block text-sm font-medium">
          Feed file (.txt or .gz)
          <Input
            id="rakuten-feed-file"
            type="file"
            accept=".txt,.gz,text/plain,application/gzip"
            required
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null)
              setPreview(null)
            }}
            className="border-input bg-background mt-2 block w-full rounded-lg border px-3 py-2.5 text-sm"
          />
        </Label>

        {file && (
          <p className="text-xs text-(--muted)">
            {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB
          </p>
        )}

        <Label className="flex items-start gap-3 text-sm">
          <Checkbox
            checked={isDelta}
            onCheckedChange={(checked: boolean) => {
              setIsDelta(checked === true)
              setPreview(null)
            }}
            className="mt-1"
          />
          <span>
            This is a delta feed
            <span className="mt-1 block text-xs text-(--muted)">
              Leave unchecked for a full catalogue. Delta deletions deactivate offers; they do not
              delete products or price history.
            </span>
          </span>
        </Label>

        <p className="text-xs text-(--muted)">
          Maximum upload size: 25 MB. Make sure the selected retailer matches the advertiser ID in
          the feed. Full feeds do not deactivate products missing from the file.
        </p>

        <div className="flex flex-wrap gap-3">
          <Button
            variant="outline"
            type="button"
            onClick={() => void handlePreview()}
            disabled={
              loading ||
              !file ||
              !retailerId ||
              !expectedMerchantId.trim() ||
              (file?.size ?? 0) > MAX_FILE_BYTES
            }
            className="rounded-xl border border-(--border) px-5 py-3 font-semibold disabled:opacity-50"
          >
            Preview without importing
          </Button>
          <Button
            type="submit"
            disabled={
              loading ||
              !file ||
              !retailerId ||
              !expectedMerchantId.trim() ||
              retailers.length === 0 ||
              (file?.size ?? 0) > MAX_FILE_BYTES
            }
            className="rounded-xl bg-[#16a36a] px-5 py-3 font-semibold text-white disabled:opacity-50"
          >
            {loading ? 'Working...' : 'Import into Worthly'}
          </Button>
        </div>
      </form>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-500">
          {error}
        </p>
      )}

      {preview && (
        <div className="mt-5 rounded-lg border border-(--border) p-3">
          <p className="font-semibold">Feed preview passed validation</p>
          <p className="mt-1 text-sm">
            {preview.merchant_name} · MID {preview.merchant_id} · {preview.retailer_name}
          </p>
          <p className="mt-1 text-xs text-(--muted)">
            {preview.is_delta ? 'Delta' : 'Full'} feed · {preview.record_count} records · generated{' '}
            {preview.generated_at}
          </p>
          <p className="mt-2 text-sm">
            Prices: {preview.records_with_price} · UPCs: {preview.records_with_upc} · MPNs:{' '}
            {preview.records_with_mpn}
          </p>
          <p className="mt-2 text-xs text-(--muted)">
            Currencies:{' '}
            {Object.entries(preview.currencies || {})
              .map(([k, v]) => k + ': ' + v)
              .join(' · ')}
          </p>
          <p className="mt-2 text-xs text-(--muted)">
            Sample: {(preview.sample_products || []).join(' · ')}
          </p>
          <p className="mt-3 text-sm font-medium">
            No database changes were made. Review the details, then import if correct.
          </p>
        </div>
      )}
      {result && (
        <div className="mt-5 rounded-xl border border-[#16a36a]/30 bg-[#16a36a]/5 p-4">
          <p className="font-semibold text-[#16a36a]">Feed imported successfully</p>
          <p className="mt-1 text-sm">
            {result.merchant_name} · Advertiser ID {result.merchant_id}
          </p>
          <p className="mt-1 text-xs text-(--muted)">
            {result.is_delta ? 'Delta feed' : 'Full feed'} · {result.processed_records} records
            processed
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-(--muted)">New products</dt>
              <dd className="font-semibold">{result.created_products}</dd>
            </div>
            <div>
              <dt className="text-(--muted)">Matched products</dt>
              <dd className="font-semibold">{result.matched_products}</dd>
            </div>
            <div>
              <dt className="text-(--muted)">New offers</dt>
              <dd className="font-semibold">{result.created_offers}</dd>
            </div>
            <div>
              <dt className="text-(--muted)">Updated offers</dt>
              <dd className="font-semibold">{result.updated_offers}</dd>
            </div>
            <div>
              <dt className="text-(--muted)">Price records</dt>
              <dd className="font-semibold">{result.price_records}</dd>
            </div>
            <div>
              <dt className="text-(--muted)">Deactivated offers</dt>
              <dd className="font-semibold">{result.deactivated_offers}</dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  )
}
