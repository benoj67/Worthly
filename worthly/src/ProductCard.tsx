import { Bookmark, Package, ArrowUpRight } from 'lucide-react'
import type { ApiProduct } from './api/products'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Card, CardContent, CardFooter } from './components/ui/card'

type ProductCardProps = {
  product: ApiProduct
  saved: boolean
  onToggleSaved: () => void
  onView: () => void
}

function ProductCard({ product, saved, onToggleSaved, onView }: ProductCardProps) {
  return (
    <Card className="group flex h-full flex-col overflow-hidden rounded-2xl border-border/80 bg-card shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-primary/35 hover:shadow-lg hover:shadow-slate-950/[0.06]">
      <button
        type="button"
        onClick={onView}
        className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-muted/40 text-left"
        aria-label={`View ${product.name} details`}
      >
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-contain p-7 transition-transform duration-300 group-hover:scale-[1.04] sm:p-8"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <Package size={38} strokeWidth={1.4} />
            <span className="text-xs">Product image unavailable</span>
          </div>
        )}
        <Badge variant="secondary" className="absolute left-3 top-3 max-w-[75%] truncate bg-background/90 backdrop-blur">
          {product.category}
        </Badge>
      </button>

      <CardContent className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
              {product.brand || 'Product'}
            </p>
            <h3 className="mt-1.5 line-clamp-2 min-h-12 text-[15px] font-semibold leading-6 tracking-tight sm:text-base">
              {product.name}
            </h3>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onToggleSaved}
            aria-label={saved ? `Remove ${product.name} from watchlist` : `Save ${product.name} to watchlist`}
            aria-pressed={saved}
            className="h-9 w-9 shrink-0 text-muted-foreground hover:text-primary"
          >
            <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />
          </Button>
        </div>

        {product.model_number && (
          <p className="mt-2 truncate text-xs text-muted-foreground">Model: {product.model_number}</p>
        )}

        <CardFooter className="mt-auto flex items-center justify-between gap-3 border-t border-border/70 px-0 pb-0 pt-4">
          <span className="text-xs text-muted-foreground">Worthly catalogue</span>
          <Button type="button" size="sm" onClick={onView}>
            View details <ArrowUpRight size={15} />
          </Button>
        </CardFooter>
      </CardContent>
    </Card>
  )
}

export default ProductCard
