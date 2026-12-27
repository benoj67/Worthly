import { Card } from './components/ui/card'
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
import { getProducts, type ApiProduct } from './api/products'
import { getRetailers, type ApiRetailer } from './api/retailers'
import { createProductPrice } from './api/prices'

type Props = { adminToken: string }

export default function AddProductPrice({ adminToken }: Props) {
  const [products, setProducts] = useState<ApiProduct[]>([])
  const [retailers, setRetailers] = useState<ApiRetailer[]>([])

  const [productId, setProductId] = useState('')
  const [retailerId, setRetailerId] = useState('')
  const [price, setPrice] = useState('')
  const [productUrl, setProductUrl] = useState('')
  const [inStock, setInStock] = useState(true)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    async function loadOptions() {
      try {
        const [productData, retailerData] = await Promise.all([getProducts(), getRetailers()])

        setProducts(productData)
        setRetailers(retailerData)
      } catch {
        setError('Unable to load products and retailers.')
      } finally {
        setLoading(false)
      }
    }

    loadOptions()
  }, [])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    try {
      setSaving(true)
      setError('')
      setMessage('')

      await createProductPrice(
        {
          product_id: Number(productId),
          retailer_id: Number(retailerId),
          price: Number(price),
          currency: 'CAD',
          product_url: productUrl.trim() || null,
          in_stock: inStock,
        },
        adminToken,
      )

      setPrice('')
      setProductUrl('')
      setMessage('Product price saved successfully!')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product price.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-(--muted)">Loading form...</p>
  }

  return (
    <Card className="border-border/80 bg-card rounded-xl border p-5 shadow-sm">
      <h3 className="text-base font-semibold tracking-tight">Add retailer price</h3>

      <p className="mt-1 text-sm text-(--muted)">
        Record a product's price from a Canadian retailer.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <Label className="mb-2 block text-sm font-medium">Product</Label>

          <Select
            value={productId || null}
            onValueChange={(value: string | null) => setProductId(value ?? '')}
            required
          >
            <SelectTrigger
              aria-label="Product"
              className="border-input bg-background w-full rounded-lg border px-3 py-2.5"
            >
              <SelectValue placeholder="Select a product" />
            </SelectTrigger>
            <SelectContent>
              {products.map((product) => (
                <SelectItem key={product.id} value={String(product.id)}>
                  {product.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label className="mb-2 block text-sm font-medium">Retailer</Label>

          <Select
            value={retailerId || null}
            onValueChange={(value: string | null) => setRetailerId(value ?? '')}
            required
          >
            <SelectTrigger
              aria-label="Retailer"
              className="border-input bg-background w-full rounded-lg border px-3 py-2.5"
            >
              <SelectValue placeholder="Select a retailer" />
            </SelectTrigger>
            <SelectContent>
              {retailers.map((retailer) => (
                <SelectItem key={retailer.id} value={String(retailer.id)}>
                  {retailer.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label className="mb-2 block text-sm font-medium">Price (CAD)</Label>

          <Input
            required
            type="number"
            min="0.01"
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="999.99"
            className="border-input bg-background w-full rounded-lg border px-3 py-2.5"
          />
        </div>

        <div>
          <Label className="mb-2 block text-sm font-medium">Product listing URL</Label>

          <Input
            type="url"
            value={productUrl}
            onChange={(e) => setProductUrl(e.target.value)}
            placeholder="https://example.ca/product"
            className="border-input bg-background w-full rounded-lg border px-3 py-2.5"
          />
        </div>

        <Label className="flex items-center gap-3 text-sm">
          <Checkbox
            checked={inStock}
            onCheckedChange={(checked: boolean) => setInStock(checked === true)}
          />
          Currently in stock
        </Label>

        <Button
          type="submit"
          disabled={saving || !products.length || !retailers.length}
          className="rounded-xl bg-[#16a36a] px-5 py-3 font-semibold text-white disabled:opacity-50"
        >
          {saving ? 'Saving price...' : 'Save product price'}
        </Button>
      </form>

      {message && <p className="mt-3 text-sm text-emerald-500">{message}</p>}

      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
    </Card>
  )
}
