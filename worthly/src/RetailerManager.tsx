 
import { useEffect, useState } from 'react'
import { Button } from './components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card'
import { Input } from './components/ui/input'
import {
  createRetailer,
  getRetailers,
  type ApiRetailer,
} from './api/retailers'

type Props = { adminToken: string }

export default function RetailerManager({ adminToken }: Props) {
  const [retailers, setRetailers] = useState<ApiRetailer[]>([])
  const [name, setName] = useState('')
  const [website, setWebsite] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    async function loadRetailers() {
      try {
        const data = await getRetailers()
        setRetailers(data)
      } catch {
        setError('Unable to load retailers.')
      } finally {
        setLoading(false)
      }
    }

    loadRetailers()
  }, [])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    try {
      setSaving(true)
      setError('')
      setMessage('')

      const retailer = await createRetailer({
        name: name.trim(),
        website: website.trim() || null,
      }, adminToken)

      setRetailers((current) => {
        const exists = current.some((item) => item.id === retailer.id)

        return exists
          ? current.map((item) =>
              item.id === retailer.id ? retailer : item
            )
          : [...current, retailer].sort((a, b) =>
              a.name.localeCompare(b.name)
            )
      })

      setName('')
      setWebsite('')
      setMessage('Retailer saved successfully!')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save retailer.'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-2xl border border-(--border) bg-(--surface) p-6">
      <h3 className="text-xl font-bold">Retailer management</h3>

      <p className="mt-1 text-sm text-(--muted)">
        Register Canadian retailers to track their product prices.
      </p>

      <form onSubmit={handleSubmit} className="mt-5 space-y-3">
        <Input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Retailer name"
          className="w-full rounded-xl border border-(--border) bg-(--background) p-3"
        />

        <Input
          type="url"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          placeholder="Website (optional, e.g. https://example.ca)"
          className="w-full rounded-xl border border-(--border) bg-(--background) p-3"
        />

        <Button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-[#16a36a] px-5 py-3 font-semibold text-white disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Add retailer'}
        </Button>
      </form>

      {message && (
        <p className="mt-3 text-sm text-emerald-500">{message}</p>
      )}

      {error && (
        <p className="mt-3 text-sm text-red-500">{error}</p>
      )}

      <div className="mt-6 border-t border-(--border) pt-5">
        <h4 className="font-semibold">
          Registered retailers ({retailers.length})
        </h4>

        {loading ? (
          <p className="mt-3 text-sm text-(--muted)">Loading retailers...</p>
        ) : retailers.length === 0 ? (
          <p className="mt-3 text-sm text-(--muted)">
            No retailers registered yet.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {retailers.map((retailer) => (
              <div
                key={retailer.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-(--background) p-3"
              >
                <div>
                  <p className="text-sm font-semibold">{retailer.name}</p>
                  {retailer.website && (
                    <a
                      href={retailer.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-[#16a36a] hover:underline"
                    >
                      Visit website
                    </a>
                  )}
                </div>

                <span className="text-xs text-(--muted)">
                  ID: {retailer.id}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
