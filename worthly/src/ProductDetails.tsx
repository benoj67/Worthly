import type { ApiProduct } from './api/products'
import { ArrowLeft } from 'lucide-react'

import ProductPriceComparison from './ProductPriceComparison'
import ProductAnalytics from './ProductAnalytics'
import DealScore from './DealScore'
import PriceHistoryChart from './PriceHistoryChart'

type ProductDetailsProps = {
  product: ApiProduct
  onBack: () => void
}

function ProductDetails({ product, onBack }: ProductDetailsProps) {
  return (
    <main className="mx-auto min-h-screen max-w-7xl px-5 py-10 lg:px-8">
      <button
        onClick={onBack}
        className="mb-8 flex items-center gap-2 text-sm font-semibold text-[#16a36a] hover:underline"
      >
        <ArrowLeft size={18} />
        Back to products
      </button>

      <section className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface)">
        {product.image_url && (
          <div className="flex max-h-96 items-center justify-center bg-(--background) p-8">
            <img
              src={product.image_url}
              alt={product.name}
              className="max-h-80 w-full object-contain"
            />
          </div>
        )}
        <div className="p-8">
        <p className="text-sm font-semibold uppercase tracking-wide text-[#16a36a]">{product.category}</p>
        <h1 className="mt-2 text-3xl font-bold">{product.name}</h1>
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
        </div>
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

export default ProductDetails
