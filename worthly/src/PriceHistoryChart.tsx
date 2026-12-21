
import { useEffect, useState } from 'react'
import {
  getPriceHistory,
  type PriceHistoryRecord,
} from './api/priceHistory'

type Props = {
  productId: number
}

export default function PriceHistoryChart({ productId }: Props) {
  const [history, setHistory] = useState<PriceHistoryRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    async function loadHistory() {
      try {
        setLoading(true)
        setError('')

        const data = await getPriceHistory(productId)

        if (!cancelled) {
          setHistory(data)
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load price history'
          )
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    loadHistory()

    return () => {
      cancelled = true
    }
  }, [productId])

  if (loading) {
    return <p className="mt-4 text-sm text-(--muted)">Loading price history...</p>
  }

  if (error) {
    return <p className="mt-4 text-sm text-red-500">{error}</p>
  }

  const cadHistory = history.filter((record) => record.currency === 'CAD')

  if (cadHistory.length === 0) {
    return (
      <p className="mt-4 text-sm text-(--muted)">
        No CAD price history available yet.
      </p>
    )
  }

  const prices = cadHistory.map((record) => Number(record.price))
  const minPrice = Math.min(...prices)
  const maxPrice = Math.max(...prices)
  const range = maxPrice - minPrice || 1

  const points = prices.map((price, index) => {
    const x = cadHistory.length === 1
      ? 50
      : (index / (cadHistory.length - 1)) * 300

    const y = 130 - ((price - minPrice) / range) * 110

    return `${x},${y}`
  }).join(' ')

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('en-CA', {
      style: 'currency',
      currency: 'CAD',
    }).format(price)

  return (
    <div className="mt-4 rounded-xl border border-(--border) bg-(--surface) p-4">
      <h4 className="text-sm font-semibold">Price history</h4>

      <div className="mt-4">
        <svg
          viewBox="0 0 300 150"
          className="h-40 w-full overflow-visible"
          role="img"
          aria-label="Historical product price chart"
        >
          {[20, 75, 130].map((y) => (
            <line
              key={y}
              x1="0"
              y1={y}
              x2="300"
              y2={y}
              stroke="currentColor"
              opacity="0.12"
              strokeDasharray="4 4"
            />
          ))}

          <polyline
            points={points}
            fill="none"
            stroke="#16a36a"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {prices.map((price, index) => {
            const x = cadHistory.length === 1
              ? 50
              : (index / (cadHistory.length - 1)) * 300

            const y = 130 - ((price - minPrice) / range) * 110

            return (
              <circle
                key={cadHistory[index].id}
                cx={x}
                cy={y}
                r="4"
                fill="#16a36a"
              />
            )
          })}
        </svg>
      </div>

      <div className="mt-2 flex justify-between text-xs text-(--muted)">
        <span>Lowest: {formatPrice(minPrice)}</span>
        <span>Highest: {formatPrice(maxPrice)}</span>
      </div>

      <p className="mt-3 text-xs text-(--muted)">
        {cadHistory.length} CAD price observations
      </p>

      <div className="mt-3 max-h-40 space-y-2 overflow-y-auto border-t border-(--border) pt-3">
        {[...cadHistory].reverse().map((record) => (
          <div
            key={record.id}
            className="flex justify-between text-xs"
          >
            <span className="text-(--muted)">
              {new Date(record.recorded_at).toLocaleDateString('en-CA')}
            </span>

            <span className="font-semibold">
              {formatPrice(Number(record.price))}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
