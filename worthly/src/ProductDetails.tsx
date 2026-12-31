import { useEffect, useState } from 'react'
import type { ApiProduct } from './api/products'
import { ArrowLeft, Barcode, Bookmark, Package, Share2, Tag } from 'lucide-react'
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
  saved: boolean
  onToggleSaved: () => void
}

function ProductDetails({ product, onBack, saved, onToggleSaved }: ProductDetailsProps) {
  const [shareFeedback, setShareFeedback] = useState('')

  useEffect(() => {
    const previousTitle = document.title
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    const previousCanonical = canonical?.href
    const pageUrl = new URL(window.location.href)
    pageUrl.searchParams.set('product', String(product.id))
    const canonicalLink = canonical || document.createElement('link')
    canonicalLink.rel = 'canonical'
    canonicalLink.href = pageUrl.toString()
    if (!canonical) document.head.appendChild(canonicalLink)

    const metaSnapshots = new Map<string, { element: HTMLMetaElement; content: string } | null>()
    const setMeta = (
      selector: string,
      attribute: 'name' | 'property',
      key: string,
      content: string,
    ) => {
      let element = document.querySelector<HTMLMetaElement>(selector)
      if (!metaSnapshots.has(selector)) {
        metaSnapshots.set(selector, element ? { element, content: element.content } : null)
      }
      if (!element) {
        element = document.createElement('meta')
        element.setAttribute(attribute, key)
        document.head.appendChild(element)
      }
      element.content = content
    }
    const description =
      product.description ||
      `Compare retailer offers for ${product.name} on Worthly. Know the price. Know the value. Buy smarter.`
    document.title = `${product.name} prices & retailer comparison | Worthly`
    setMeta('meta[name="description"]', 'name', 'description', description.slice(0, 300))
    setMeta('meta[property="og:type"]', 'property', 'og:type', 'product')
    setMeta('meta[property="og:title"]', 'property', 'og:title', document.title)
    setMeta(
      'meta[property="og:description"]',
      'property',
      'og:description',
      description.slice(0, 300),
    )
    setMeta('meta[property="og:url"]', 'property', 'og:url', pageUrl.toString())
    if (product.image_url)
      setMeta('meta[property="og:image"]', 'property', 'og:image', product.image_url)

    const structuredData = document.createElement('script')
    structuredData.type = 'application/ld+json'
    structuredData.dataset['worthlyProductSchema'] = 'true'
    structuredData.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      description,
      sku: product.model_number || undefined,
      category: product.category,
      image: product.image_url || undefined,
      brand: product.brand ? { '@type': 'Brand', name: product.brand } : undefined,
    })
    document.head.appendChild(structuredData)

    return () => {
      document.title = previousTitle
      for (const [selector, snapshot] of metaSnapshots) {
        if (snapshot) snapshot.element.content = snapshot.content
        else document.querySelector(selector)?.remove()
      }
      structuredData.remove()
      if (previousCanonical) canonicalLink.href = previousCanonical
      else canonicalLink.remove()
    }
  }, [product])

  async function handleShare() {
    const shareUrl = new URL(window.location.href)
    shareUrl.searchParams.set('product', String(product.id))
    const shareData = {
      title: `${product.name} | Worthly`,
      text: `Compare prices for ${product.name} on Worthly.`,
      url: shareUrl.toString(),
    }

    setShareFeedback('')
    try {
      if (navigator.share) {
        await navigator.share(shareData)
        setShareFeedback('Share sheet opened')
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareData.url)
        setShareFeedback('Product link copied')
      } else {
        setShareFeedback('Sharing is not available in this browser')
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setShareFeedback('Unable to share this product right now')
    }
  }

  return (
    <main className="bg-background min-h-screen">
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-7 lg:px-8 lg:py-10">
        <div className="border-border/70 mb-6 flex flex-wrap items-center justify-between gap-3 border-b pb-4">
          <Button
            type="button"
            variant="ghost"
            onClick={onBack}
            className="text-muted-foreground hover:text-foreground -ml-3 gap-2"
          >
            <ArrowLeft size={17} /> Back to search
          </Button>
          <div className="flex items-center gap-2">
            <span aria-live="polite" className="text-muted-foreground text-xs">
              {shareFeedback}
            </span>
            <Button
              type="button"
              variant="outline"
              onClick={onToggleSaved}
              aria-pressed={saved}
              className="gap-2"
            >
              <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />{' '}
              {saved ? 'Saved to watchlist' : 'Save to watchlist'}
            </Button>
            <Button type="button" variant="outline" onClick={handleShare} className="gap-2">
              <Share2 size={16} /> Share product
            </Button>
          </div>
        </div>

        <nav
          aria-label="Breadcrumb"
          className="text-muted-foreground mb-6 flex flex-wrap items-center gap-2 text-xs"
        >
          <span>Worthly</span>
          <span aria-hidden="true">/</span>
          <span>Products</span>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="text-foreground font-medium">
            {product.category}
          </span>
        </nav>

        <section className="grid items-start gap-5 sm:gap-7 lg:grid-cols-[minmax(0,1.05fr)_minmax(340px,.95fr)] lg:gap-9">
          <Card className="border-border/80 overflow-hidden shadow-sm">
            <CardContent className="bg-muted/30 flex min-h-[300px] items-center justify-center p-6 sm:min-h-[420px] sm:p-8">
              {product.image_url ? (
                <img
                  src={product.image_url}
                  alt={product.name}
                  fetchPriority="high"
                  decoding="async"
                  className="max-h-[400px] w-full object-contain"
                />
              ) : (
                <div className="text-muted-foreground flex flex-col items-center gap-3">
                  <Package size={54} strokeWidth={1.2} />
                  <span className="text-sm">Product image unavailable</span>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="flex flex-col">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{product.category}</Badge>
              {product.brand && <Badge variant="outline">{product.brand}</Badge>}
            </div>
            <h1 className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl">
              {product.name}
            </h1>
            <p className="text-muted-foreground mt-4 text-base leading-7">
              {product.description ||
                'Compare available retailer offers below. Product specifications may be limited while the catalogue grows.'}
            </p>

            <Card className="border-border/80 mt-6 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Product information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-muted-foreground inline-flex items-center gap-2">
                    <Tag size={15} /> Brand
                  </span>
                  <span className="text-right font-medium">{product.brand || 'Not specified'}</span>
                </div>
                <div className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-muted-foreground inline-flex items-center gap-2">
                    <Package size={15} /> Model
                  </span>
                  <span className="text-right font-medium">
                    {product.model_number || 'Not specified'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4 text-sm">
                  <span className="text-muted-foreground inline-flex items-center gap-2">
                    <Barcode size={15} /> Worthly ID
                  </span>
                  <span className="text-muted-foreground font-mono text-xs">#{product.id}</span>
                </div>
              </CardContent>
            </Card>
            <p className="text-muted-foreground mt-4 text-xs leading-5">
              Retailer prices and availability can change. Compare the latest available offers
              before purchasing.
            </p>
          </div>
        </section>

        <section className="border-border/70 mt-10 border-t pt-8 sm:mt-12 sm:pt-10">
          <div className="mb-5">
            <p className="text-primary text-xs font-semibold tracking-[0.16em] uppercase">
              Make an informed decision
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Price & value overview
            </h2>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="border-border/80 shadow-sm">
              <CardContent className="p-5 sm:p-6">
                <ProductPriceComparison productId={product.id} />
              </CardContent>
            </Card>
            <Card className="border-border/80 shadow-sm">
              <CardContent className="p-5 sm:p-6">
                <ProductAnalytics productId={product.id} />
              </CardContent>
            </Card>
            <Card className="border-border/80 shadow-sm">
              <CardContent className="p-5 sm:p-6">
                <DealScore productId={product.id} />
              </CardContent>
            </Card>
            <Card className="border-border/80 shadow-sm">
              <CardContent className="p-5 sm:p-6">
                <PriceHistoryChart productId={product.id} />
              </CardContent>
            </Card>
          </div>
        </section>
      </div>
    </main>
  )
}

export default ProductDetails
