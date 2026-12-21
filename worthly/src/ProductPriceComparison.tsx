
import { useEffect, useState } from 'react'
import {
  getProductPrices,
  type ProductPrice,
} from './api/prices'

type Props = {
  productId: number
}

export default function ProductPriceComparison({ productId }: Props) {
  const [prices, setPrices] = useState<ProductPrice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    async function loadPrices() {
      try {
        setLoading(true)
        setError('')

        const data = await getProductPrices(productId)

        if (!cancelled) {
          setPrices(data)
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load prices'
          )
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    loadPrices()

    return () => {
      cancelled = true
    }
  }, [productId])

  if (loading) {
    return <p className="mt-4 text-sm text-(--muted)">Loading prices...</p>
  }

  if (error) {
    return <p className="mt-4 text-sm text-red-500">{error}</p>
  }

  if (prices.length === 0) {
    return (
      <p className="mt-4 text-sm text-(--muted)">
        No retailer prices available yet.
      </p>
    )
  }

  return (
    <div className="mt-4 border-t border-(--border) pt-4">
      <h4 className="mb-3 text-sm font-semibold">
        Retailer price comparison
      </h4>

      <div className="space-y-3">
        {prices.map((item, index) => (
          <div
            key={item.id}
            className="flex items-center justify-between gap-3"
          >
            <div>
              <p className="text-sm font-medium">
                {item.retailer_name}
              </p>

              {(index === 0 || prices[index - 1].currency !== item.currency) && (
                <span className="text-xs font-medium text-[#16a36a]">
                  Lowest {item.currency} price
                </span>
              )}
            </div>

            <div className="text-right">
              <p className="text-sm font-bold">
                {new Intl.NumberFormat('en-CA', {
                  style: 'currency',
                  currency: item.currency,
                }).format(Number(item.price))}
              </p>

              {item.product_url && (
                <a
                  href={item.product_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-[#16a36a] hover:underline"
                >
                  View retailer
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
