
import { useState } from 'react'
import { Button } from './components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card'
import { Input } from './components/ui/input'
import { Textarea } from './components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select'
import {
  createProduct,
  type ApiProduct,
  type ProductCreate,
} from './api/products'

type Props = {
  onProductAdded: (product: ApiProduct) => void
  adminToken: string
}

export default function AddProduct({ onProductAdded, adminToken }: Props) {
  const [name, setName] = useState('')
  const [brand, setBrand] = useState('')
  const [category, setCategory] = useState('Computers')
  const [description, setDescription] = useState('')
  const [modelNumber, setModelNumber] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    try {
      setLoading(true)
      setMessage('')
      setError('')

      const product: ProductCreate = {
        name: name.trim(),
        brand: brand.trim() || null,
        category,
        description: description.trim() || null,
        model_number: modelNumber.trim() || null,
      }

      const createdProduct = await createProduct(product, adminToken)

      onProductAdded(createdProduct)

      setName('')
      setBrand('')
      setCategory('Computers')
      setDescription('')
      setModelNumber('')
      setMessage('Product successfully added to Worthly!')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to add product'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-(--border) bg-(--surface) p-6"
    >
      <h3 className="text-xl font-bold">Add a product</h3>

      <p className="mt-1 text-sm text-(--muted)">
        Add a product to the Worthly database.
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Product name"
          className="rounded-xl border border-(--border) bg-(--background) p-3"
        />

        <Input
          value={brand}
          onChange={(e) => setBrand(e.target.value)}
          placeholder="Brand"
          className="rounded-xl border border-(--border) bg-(--background) p-3"
        />

        <Select value={category} onValueChange={(value) => setCategory(value ?? 'Computers')}>
          <SelectTrigger aria-label="Product category" className="w-full rounded-xl border border-(--border) bg-(--background) px-3 py-3">
            <SelectValue placeholder="Select a category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="Computers">Computers</SelectItem>
            <SelectItem value="Laptops">Laptops</SelectItem>
            <SelectItem value="Smartphones">Smartphones</SelectItem>
            <SelectItem value="Tablets">Tablets</SelectItem>
            <SelectItem value="Gaming">Gaming</SelectItem>
            <SelectItem value="Electronics">Electronics</SelectItem>
          </SelectContent>
        </Select>

        <Input
          value={modelNumber}
          onChange={(e) => setModelNumber(e.target.value)}
          placeholder="Model number (optional)"
          className="rounded-xl border border-(--border) bg-(--background) p-3"
        />

        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Product description (optional)"
          rows={3}
          className="sm:col-span-2"
        />
      </div>

      <Button
        type="submit"
        disabled={loading}
        className="mt-5 rounded-xl bg-[#16a36a] px-5 py-3 font-semibold text-white disabled:opacity-50"
      >
        {loading ? 'Adding product...' : 'Add product'}
      </Button>

      {message && (
        <p className="mt-3 text-sm text-emerald-500">{message}</p>
      )}

      {error && (
        <p className="mt-3 text-sm text-red-500">{error}</p>
      )}
    </form>
  )
}
