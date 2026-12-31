import { useState } from 'react'
import { Bookmark, Package, ArrowUpRight } from 'lucide-react'
import type { ApiProduct } from './api/products'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Card, CardContent, CardFooter } from './components/ui/card'

function ProductImage({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false)

  if (!src || failed) {
    return (
      <div
        className="text-muted-foreground flex h-full w-full flex-col items-center justify-center gap-2"
        role="img"
        aria-label={`Image unavailable for ${alt}`}
      >
        <Package size={38} strokeWidth={1.4} />
        <span className="text-xs">Product image unavailable</span>
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-full w-full object-contain p-7 transition-transform duration-300 group-hover:scale-[1.04] sm:p-8"
    />
  )
}

type ProductCardProps = {
  product: ApiProduct
  saved: boolean
  onToggleSaved: () => void
  comparing: boolean
  onToggleCompare: () => void
  onView: () => void
}

function ProductCard({
  product,
  saved,
  onToggleSaved,
  comparing,
  onToggleCompare,
  onView,
}: ProductCardProps) {
  return (
    <Card className="group border-border/80 bg-card hover:border-primary/35 flex h-full flex-col overflow-hidden rounded-2xl shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-lg hover:shadow-slate-950/[0.06]">
      <Button
        type="button"
        variant="ghost"
        onClick={onView}
        className="bg-muted/40 relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden text-left"
        aria-label={`View ${product.name} details`}
      >
        <ProductImage
          key={product.image_url || product.id}
          src={product.image_url}
          alt={product.name}
        />
        <Badge
          variant="secondary"
          className="bg-background/90 absolute top-3 left-3 max-w-[75%] truncate backdrop-blur"
        >
          {product.category}
        </Badge>
      </Button>

      <CardContent className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-primary text-[11px] font-semibold tracking-[0.14em] uppercase">
              {product.brand || 'Product'}
            </p>
            <h3 className="mt-1.5 line-clamp-2 min-h-12 text-[15px] leading-6 font-semibold tracking-tight sm:text-base">
              {product.name}
            </h3>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onToggleSaved}
            aria-label={
              saved ? `Remove ${product.name} from watchlist` : `Save ${product.name} to watchlist`
            }
            aria-pressed={saved}
            className="text-muted-foreground hover:text-primary h-9 w-9 shrink-0"
          >
            <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />
          </Button>
          <Button
            type="button"
            variant={comparing ? 'secondary' : 'outline'}
            size="sm"
            onClick={onToggleCompare}
            aria-pressed={comparing}
            aria-label={
              comparing ? `Remove ${product.name} from comparison` : `Compare ${product.name}`
            }
            className="h-9 shrink-0 px-2 text-xs"
          >
            {comparing ? 'Comparing' : 'Compare'}
          </Button>
        </div>

        {product.model_number && (
          <p className="text-muted-foreground mt-2 truncate text-xs">
            Model: {product.model_number}
          </p>
        )}

        <CardFooter className="border-border/70 mt-auto flex items-center justify-between gap-3 border-t px-0 pt-4 pb-0">
          <span className="text-muted-foreground text-xs">Worthly catalogue</span>
          <Button type="button" size="sm" onClick={onView}>
            View details <ArrowUpRight size={15} />
          </Button>
        </CardFooter>
      </CardContent>
    </Card>
  )
}

export default ProductCard
