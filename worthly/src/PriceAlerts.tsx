
import { useState } from 'react'
import { Bell, Trash2 } from 'lucide-react'
import type { ApiProduct } from './api/products'

type PriceAlert = {
  productName: string
  targetPrice: number
}

type PriceAlertsProps = {
  products: ApiProduct[]
}

function PriceAlerts({ products }: PriceAlertsProps) {
  const [alerts, setAlerts] = useState<PriceAlert[]>(() => {
    const saved = localStorage.getItem('worthly-price-alerts')
    return saved ? JSON.parse(saved) : []
  })

  const [selectedProduct, setSelectedProduct] = useState('')
  const [targetPrice, setTargetPrice] = useState('')

  function saveAlert() {
    const price = Number(targetPrice)

    if (!selectedProduct || !price || price <= 0) return

    const updated = [
      ...alerts.filter((alert) => alert.productName !== selectedProduct),
      { productName: selectedProduct, targetPrice: price },
    ]

    setAlerts(updated)
    localStorage.setItem('worthly-price-alerts', JSON.stringify(updated))
    setSelectedProduct('')
    setTargetPrice('')
  }

  function removeAlert(productName: string) {
    const updated = alerts.filter(
      (alert) => alert.productName !== productName,
    )
    setAlerts(updated)
    localStorage.setItem('worthly-price-alerts', JSON.stringify(updated))
  }

  return (
    <section id="price-alerts" className="mx-auto max-w-7xl px-5 py-16 lg:px-8">
      <div className="mb-8">
        <p className="text-sm font-semibold uppercase tracking-widest text-[#16a36a]">
          Price tracking
        </p>
        <h2 className="mt-2 text-3xl font-bold">Price alerts</h2>
        <p className="mt-2 text-sm text-(--muted)">
          Set a target price for products in Worthly's database. Alerts are currently saved in this browser; automatic notifications are not active yet.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <div className="rounded-2xl border border-(--border) bg-(--surface) p-6">
          <h3 className="mb-5 font-semibold">Create an alert</h3>

          <label className="mb-2 block text-sm">Product</label>
          <select
            value={selectedProduct}
            onChange={(event) => setSelectedProduct(event.target.value)}
            className="mb-5 w-full rounded-xl border border-(--border) bg-(--background) p-3"
          >
            <option value="">Choose a product</option>
            {products.map((product) => (
              <option key={product.name} value={product.name}>
                {product.name}
              </option>
            ))}
          </select>

          <label className="mb-2 block text-sm">Target price (CAD)</label>
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={targetPrice}
            onChange={(event) => setTargetPrice(event.target.value)}
            placeholder="e.g. 999.99"
            className="mb-5 w-full rounded-xl border border-(--border) bg-(--background) p-3"
          />

          <button
            onClick={saveAlert}
            disabled={!selectedProduct || !targetPrice || Number(targetPrice) <= 0}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#16a36a] p-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Bell size={18} />
            Save price alert
          </button>
        </div>

        <div className="rounded-2xl border border-(--border) bg-(--surface) p-6">
          <h3 className="mb-5 font-semibold">Your active alerts</h3>

          {alerts.length === 0 ? (
            <p className="text-sm text-(--muted)">
              You haven't created any price alerts yet.
            </p>
          ) : (
            <div className="space-y-4">
              {alerts.map((alert) => (
                <div
                  key={alert.productName}
                  className="flex items-center justify-between gap-4 border-b border-(--border) pb-4"
                >
                  <div>
                    <p className="font-semibold">{alert.productName}</p>
                    <p className="mt-1 text-sm text-(--muted)">
                      Notify me below ${alert.targetPrice.toFixed(2)} CAD
                    </p>
                  </div>

                  <button
                    onClick={() => removeAlert(alert.productName)}
                    aria-label={`Remove alert for ${alert.productName}`}
                    className="text-(--muted) hover:text-red-500"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export default PriceAlerts
