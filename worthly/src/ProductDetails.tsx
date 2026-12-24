import type { ApiProduct } from './api/products'
import { ArrowLeft, Barcode, Package, Tag } from 'lucide-react'
import ProductPriceComparison from './ProductPriceComparison'
import ProductAnalytics from './ProductAnalytics'
import DealScore from './DealScore'
import PriceHistoryChart from './PriceHistoryChart'
import { Button } from './components/ui/button'
import { Badge } from './components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card'

type ProductDetailsProps = {
  product: ApiProduct
  onBack: () => void
}

function ProductDetails({ product, onBack }: ProductDetailsProps) {
  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-5 py-6 lg:px-8 lg:py-9">
        <Button type="button" variant="ghost" onClick={onBack} className="mb-5 -ml-3 gap-2 text-muted-foreground hover:text-foreground">
          <ArrowLeft size={17} /> Back to search
        </Button>

        <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Worthly</span><span>/</span><span>Products</span><span>/</span><span className="font-medium text-foreground">{product.category}</span>
        </div>

        <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,.9fr)]">
          <Card className="overflow-hidden border-border/80 shadow-sm">
            <CardContent className="flex min-h-[300px] items-center justify-center bg-muted/30 p-6 sm:min-h-[420px] sm:p-8">
              {product.image_url ? (
                <img src={product.image_url} alt={product.name} className="max-h-[400px] w-full object-contain" />
              ) : (
                <div className="flex flex-col items-center gap-3 text-muted-foreground"><Package size={54} strokeWidth={1.2}/><span className="text-sm">Product image unavailable</span></div>
              )}
            </CardContent>
          </Card>

          <div className="flex flex-col">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{product.category}</Badge>
              {product.brand && <Badge variant="outline">{product.brand}</Badge>}
            </div>
            <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{product.name}</h1>
            <p className="mt-4 text-base leading-7 text-muted-foreground">{product.description || 'Product details and retailer offers are collected as Worthly expands its catalogue.'}</p>

            <Card className="mt-6 border-border/80 shadow-sm">
              <CardHeader className="pb-3"><CardTitle className="text-base">Product information</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between gap-4 text-sm"><span className="inline-flex items-center gap-2 text-muted-foreground"><Tag size={15}/> Brand</span><span className="font-medium text-right">{product.brand || 'Not specified'}</span></div>
                <div className="flex items-center justify-between gap-4 text-sm"><span className="inline-flex items-center gap-2 text-muted-foreground"><Package size={15}/> Model</span><span className="font-medium text-right">{product.model_number || 'Not specified'}</span></div>
                <div className="flex items-center justify-between gap-4 text-sm"><span className="inline-flex items-center gap-2 text-muted-foreground"><Barcode size={15}/> Worthly ID</span><span className="font-mono text-xs text-muted-foreground">#{product.id}</span></div>
              </CardContent>
            </Card>
            <p className="mt-4 text-xs leading-5 text-muted-foreground">Retailer prices and availability can change. Compare the latest available offers before purchasing.</p>
          </div>
        </section>

        <section className="mt-8">
          <div className="mb-5"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Make an informed decision</p><h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Price & value overview</h2></div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="border-border/80 shadow-sm"><CardContent className="p-5 sm:p-6"><ProductPriceComparison productId={product.id} /></CardContent></Card>
            <Card className="border-border/80 shadow-sm"><CardContent className="p-5 sm:p-6"><ProductAnalytics productId={product.id} /></CardContent></Card>
            <Card className="border-border/80 shadow-sm"><CardContent className="p-5 sm:p-6"><DealScore productId={product.id} /></CardContent></Card>
            <Card className="border-border/80 shadow-sm"><CardContent className="p-5 sm:p-6"><PriceHistoryChart productId={product.id} /></CardContent></Card>
          </div>
        </section>
      </div>
    </main>
  )
}

export default ProductDetails
