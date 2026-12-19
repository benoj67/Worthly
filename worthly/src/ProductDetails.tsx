import type { Product } from './data/products'
import type { ApiProduct } from './api/products'
import { ArrowLeft, TrendingDown } from 'lucide-react'

import ProductPriceComparison from './ProductPriceComparison'
import ProductAnalytics from './ProductAnalytics'
import DealScore from './DealScore'
import PriceHistoryChart from './PriceHistoryChart'


type ProductDetailsProps = {
  product: Product | ApiProduct
  onBack: () => void
}

function ProductDetails({ product, onBack }: ProductDetailsProps) {

  if ('id' in product) {
    return (
      <main className="mx-auto min-h-screen max-w-7xl px-5 py-10 lg:px-8">

        <button
          onClick={onBack}
          className="mb-8 flex items-center gap-2 text-sm font-semibold text-[#16a36a] hover:underline"
        >
          <ArrowLeft size={18} />
          Back to products
        </button>

        <section className="rounded-2xl border border-(--border) bg-(--surface) p-8">
          <p className="text-sm text-(--muted)">
            {product.category}
          </p>

          <h1 className="mt-2 text-3xl font-bold">
            {product.name}
          </h1>

          <p className="mt-3 text-sm text-(--muted)">
            Brand: {product.brand || 'Not specified'}
          </p>

          {product.model_number && (
            <p className="mt-2 text-sm text-(--muted)">
              Model: {product.model_number}
            </p>
          )}

          <p className="mt-4 leading-7 text-(--muted)">
            {product.description || 'No product description available.'}
          </p>

          <p className="mt-4 text-xs text-(--muted)">
            Worthly database product ID: {product.id}
          </p>
        </section>

        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-(--border) bg-(--surface) p-6">
            <ProductPriceComparison productId={product.id} />
          </section>

          <section className="rounded-2xl border border-(--border) bg-(--surface) p-6">
            <ProductAnalytics productId={product.id} />
          </section>

          <section className="rounded-2xl border border-(--border) bg-(--surface) p-6">
            <DealScore productId={product.id} />
          </section>

          <section className="rounded-2xl border border-(--border) bg-(--surface) p-6">
            <PriceHistoryChart productId={product.id} />
          </section>
        </div>
      </main>
    )
  }

  const ProductIcon = product.icon

  const chartPoints = product.history
    .map((value, index) => {
      const x = (index / (product.history.length - 1)) * 600
      const y = 150 - value
      return `${x},${y}`
    })
    .join(' ')

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-5 py-10 lg:px-8">
      <button
        onClick={onBack}
        className="mb-8 flex items-center gap-2 text-sm font-semibold text-[#16a36a] hover:underline"
      >
        <ArrowLeft size={18} />
        Back to products
      </button>

      <div className="grid gap-8 lg:grid-cols-2">
        <section className="rounded-2xl border border-(--border) bg-(--surface) p-8">
          <div className="flex h-64 items-center justify-center rounded-xl bg-(--background)">
            <ProductIcon size={100} strokeWidth={1.2} className="text-(--muted)" />
          </div>

          <p className="mt-6 text-sm text-(--muted)">{product.category}</p>
          <h1 className="mt-2 text-3xl font-bold">{product.name}</h1>
          <p className="mt-3 leading-7 text-(--muted)">{product.description}</p>
        </section>

        <section className="space-y-5">
          <div className="rounded-2xl border border-(--border) bg-(--surface) p-6">
            <p className="text-sm text-(--muted)">Current example price</p>
            <p className="mt-2 text-4xl font-bold">{product.price}</p>
            <p className="mt-2 text-sm text-(--muted) line-through">
              Previous price: {product.previousPrice}
            </p>

            <div className="mt-6 grid grid-cols-2 gap-4 border-t border-(--border) pt-5">
              <div>
                <p className="text-xs text-(--muted)">Historical average</p>
                <p className="mt-1 text-lg font-semibold">{product.historicalAverage}</p>
              </div>
              <div>
                <p className="text-xs text-(--muted)">All-time low</p>
                <p className="mt-1 text-lg font-semibold text-[#16a36a]">{product.allTimeLow}</p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-(--border) bg-(--surface) p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-(--muted)">Worthly deal score</p>
                <p className="mt-1 text-4xl font-bold">{product.dealScore}/100</p>
              </div>
              <div className="rounded-xl bg-[#16a36a]/10 p-4 text-[#16a36a]">
                <TrendingDown size={28} />
              </div>
            </div>
            <p className="mt-4 text-sm text-(--muted)">
              {product.dealLabel}. This is an illustrative score until real price data is connected.
            </p>
          </div>
        </section>
      </div>

      <section className="mt-8 rounded-2xl border border-(--border) bg-(--surface) p-6">
        <h2 className="text-xl font-bold">Price history</h2>
        <p className="mt-1 text-sm text-(--muted)">
          Example price trend — historical tracking is not connected yet.
        </p>

        <div className="mt-6">
          <svg viewBox="0 0 600 160" className="w-full overflow-visible" role="img" aria-label="Illustrative price history chart">
            <line x1="0" y1="150" x2="600" y2="150" stroke="currentColor" opacity="0.15" />
            <polyline
              points={chartPoints}
              fill="none"
              stroke="#16a36a"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </section>

      <section className="mt-8 rounded-2xl border border-(--border) bg-(--surface) p-6">
        <h2 className="text-xl font-bold">Retailer comparison</h2>
        <p className="mt-1 text-sm text-(--muted)">
          Example listing. Live retailer prices and shipping costs are not connected yet.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-(--border) pt-5">
          <div>
            <p className="font-semibold">{product.retailer}</p>
            <p className="mt-1 text-xs text-(--muted)">Illustrative listing</p>
          </div>
          <p className="text-xl font-bold">{product.price}</p>
        </div>
      </section>
    </main>
  )
}

export default ProductDetails
