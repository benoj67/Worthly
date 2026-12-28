import { useQuery } from '@tanstack/react-query'
import { getProductAnalytics } from './api/analytics'

type Props = {
  productId: number
}

function formatPrice(price: number | null) {
  if (price === null) return 'Not available'

  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
  }).format(Number(price))
}

export default function ProductAnalytics({ productId }: Props) {
  const {
    data: analytics,
    isLoading: loading,
    error,
  } = useQuery({
    queryKey: ['product-analytics', productId],
    queryFn: ({ signal }) => getProductAnalytics(productId, signal),
    staleTime: 60_000,
  })

  if (loading) {
    return <p className="mt-4 text-sm text-(--muted)">Loading analytics...</p>
  }

  if (error) {
    return <p className="mt-4 text-sm text-red-500">{error.message}</p>
  }

  if (!analytics || analytics.price_count === 0) {
    return <p className="mt-4 text-sm text-(--muted)">Not enough price history yet.</p>
  }

  const metrics = [
    { label: 'Average price', value: formatPrice(analytics.average_price) },
    { label: 'Lowest recorded', value: formatPrice(analytics.lowest_price) },
    { label: 'Highest recorded', value: formatPrice(analytics.highest_price) },
    { label: 'Price records', value: analytics.price_count.toString() },
  ]

  return (
    <div className="mt-4 border-t border-(--border) pt-4">
      <h4 className="mb-3 text-sm font-semibold">Price intelligence</h4>

      <div className="grid grid-cols-2 gap-3">
        {metrics.map((metric) => (
          <div key={metric.label} className="rounded-xl bg-(--background) p-3">
            <p className="text-xs text-(--muted)">{metric.label}</p>

            <p className="mt-1 text-sm font-semibold">{metric.value}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
