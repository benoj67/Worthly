import { Alert, AlertDescription } from './components/ui/alert'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { RefreshCw, ShieldAlert } from 'lucide-react'

type DuplicateProduct = {
  id: number
  name: string
  brand: string | null
  model_number: string | null
  category: string | null
  image_url: string | null
}

type DuplicateGroup = {
  match_type: string
  confidence: 'high' | 'review'
  reason: string
  products: DuplicateProduct[]
}

type DuplicateResponse = {
  candidate_groups: DuplicateGroup[]
  total_candidate_groups: number
  automatic_merging: false
}

type Props = {
  adminToken: string
  refreshKey?: number
}

const API_URL = 'https://worthly-api.onrender.com'

export default function CatalogueDuplicateReview({ adminToken, refreshKey = 0 }: Props) {
  const [data, setData] = useState<DuplicateResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const requestIdRef = useRef(0)

  const loadCandidates = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError('')
    try {
      const response = await fetch(
        `${API_URL}/api/admin/catalogue-duplicate-candidates?limit=100`,
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        },
      )
      if (requestId !== requestIdRef.current) return
      const result = await response.json().catch(() => null)
      if (requestId !== requestIdRef.current) return
      if (!response.ok) throw new Error(result?.detail || 'Unable to load duplicate candidates.')
      setData(result as DuplicateResponse)
    } catch (err) {
      if (requestId !== requestIdRef.current) return
      setError(err instanceof Error ? err.message : 'Unable to load duplicate candidates.')
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }, [adminToken])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCandidates()
    }, 0)
    return () => {
      window.clearTimeout(timer)
      requestIdRef.current += 1
    }
  }, [adminToken, refreshKey, loadCandidates])

  return (
    <section className="border-border/80 bg-card mb-8 rounded-2xl border p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold tracking-tight">Possible duplicate products</h3>
            {data && <Badge variant="secondary">{data.total_candidate_groups} groups</Badge>}
          </div>
          <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
            Review similar catalogue records before making any manual data changes.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadCandidates()}
          disabled={loading}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          {loading ? 'Checking…' : 'Refresh'}
        </Button>
      </div>

      <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-sm">
        <ShieldAlert size={17} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <p className="text-muted-foreground">
          Review only. Worthly does not automatically merge, edit, or delete any product records.
        </p>
      </div>

      {error && (
        <Alert variant="destructive" className="mt-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {loading && !data && (
        <p role="status" className="text-muted-foreground mt-4 text-sm">
          Checking for possible duplicates…
        </p>
      )}
      {data && data.candidate_groups.length === 0 && (
        <div className="border-border mt-4 rounded-xl border border-dashed p-6 text-center">
          <p className="text-sm font-medium">No duplicate candidates found</p>
          <p className="text-muted-foreground mt-1 text-xs">
            The current catalogue has no matching brand, name, and model groups.
          </p>
        </div>
      )}

      <div className="mt-4 space-y-4">
        {data?.candidate_groups.map((group, index) => (
          <article
            key={`${group.match_type}-${group.products.map((product) => product.id).join('-')}`}
            className="border-border/80 rounded-xl border p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">Candidate group {index + 1}</p>
              <Badge variant={group.confidence === 'high' ? 'default' : 'secondary'}>
                {group.confidence === 'high' ? 'High confidence' : 'Needs review'}
              </Badge>
            </div>
            <p className="text-muted-foreground mt-1 text-xs">{group.reason}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {group.products.map((product) => (
                <div key={product.id} className="bg-muted/40 flex min-w-0 gap-3 rounded-lg p-3">
                  <div className="border-border bg-background flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border">
                    {product.image_url ? (
                      <img
                        src={product.image_url}
                        alt=""
                        loading="lazy"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="text-muted-foreground text-xs">No image</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-sm font-medium">{product.name}</p>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {product.brand || 'Brand missing'} · ID {product.id}
                    </p>
                    <p className="text-muted-foreground mt-1 text-xs">
                      Model: {product.model_number || 'Not recorded'}
                    </p>
                    {product.category && (
                      <p className="text-muted-foreground mt-1 text-xs">{product.category}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </article>
        ))}
      </div>
      {data && data.total_candidate_groups > data.candidate_groups.length && (
        <p className="text-muted-foreground mt-3 text-xs">
          Showing the first {data.candidate_groups.length} of {data.total_candidate_groups} groups.
          The endpoint is limited to 100 per request.
        </p>
      )}
    </section>
  )
}
