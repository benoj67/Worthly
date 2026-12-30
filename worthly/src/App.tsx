import { Label } from './components/ui/label'
import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import ProductCard from './ProductCard'
import { toggleComparedProduct } from './lib/productComparison'
import { Button } from './components/ui/button'
import { Badge } from './components/ui/badge'
import { Input } from './components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './components/ui/select'
import type { ApiProduct } from './api/products'
import { apiUrl } from './api/client'
import { productQueries, productQueryKeys } from './api/queries'
import { addRecentSearch, addRecentlyViewedProduct, persistRecentSearches, persistRecentlyViewed, persistWatchlist, readRecentSearches, readRecentlyViewed } from './lib/storage'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Menu,
  Moon,
  Package,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  RefreshCw,
  Sun,
  TrendingDown,
  X,
  Bookmark,
} from 'lucide-react'

const UnifiedMarketplaceSearch = lazy(() => import('./UnifiedMarketplaceSearch'))
const ProductDetails = lazy(() => import('./ProductDetails'))
const PriceAlerts = lazy(() => import('./PriceAlerts'))
const AddProduct = lazy(() => import('./AddProduct'))
const RetailerManager = lazy(() => import('./RetailerManager'))
const AddProductPrice = lazy(() => import('./AddProductPrice'))
const RakutenFeedImport = lazy(() => import('./RakutenFeedImport'))
const CatalogueHealth = lazy(() => import('./CatalogueHealth'))
const CatalogueDuplicateReview = lazy(() => import('./CatalogueDuplicateReview'))
const AffiliateClickAnalytics = lazy(() => import('./AffiliateClickAnalytics'))
const EbaySearch = lazy(() => import('./EbaySearch'))

function App() {
  const queryClient = useQueryClient()
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const savedTheme = localStorage.getItem('worthly-theme')
      if (savedTheme === 'dark') return true
      if (savedTheme === 'light') return false
    } catch {
      // Storage can be unavailable in private or restricted browsing contexts.
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
  })

  const initialCatalogueParams = new URLSearchParams(window.location.search)
  const initialSearch = initialCatalogueParams.get('q')?.trim() || ''
  const initialCategory = initialCatalogueParams.get('category') || 'All'
  const requestedSort = initialCatalogueParams.get('sort')
  const initialSort =
    requestedSort === 'category' || requestedSort === 'newest' ? requestedSort : 'name'
  const [search, setSearch] = useState(initialSearch)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [searchMessage, setSearchMessage] = useState('')
  const [selectedDatabaseCategory, setSelectedDatabaseCategory] = useState(initialCategory)
  const [apiSort, setApiSort] = useState(initialSort)
  const [activeSearch, setActiveSearch] = useState(initialSearch)
  const [searchRequestId, setSearchRequestId] = useState(0)
  const catalogueRequestRef = useRef(0)
  const [apiProducts, setApiProducts] = useState<ApiProduct[]>([])
  const [apiLoading, setApiLoading] = useState(true)
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false)
  const [hasMoreProducts, setHasMoreProducts] = useState(false)
  const [availableCategories, setAvailableCategories] = useState<string[]>([])
  const [watchlistProducts, setWatchlistProducts] = useState<ApiProduct[]>([])
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<number[]>(() => {
    try {
      return readRecentlyViewed(window.localStorage)
    } catch {
      return []
    }
  })
  const [recentlyViewedProducts, setRecentlyViewedProducts] = useState<ApiProduct[]>([])
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      return readRecentSearches(window.localStorage)
    } catch {
      return []
    }
  })
  const [apiError, setApiError] = useState('')
  const [adminTokenInput, setAdminTokenInput] = useState('')
  const [adminToken, setAdminToken] = useState('')
  const [adminAccessError, setAdminAccessError] = useState('')
  const [adminChecking, setAdminChecking] = useState(false)
  const [healthRefreshKey, setHealthRefreshKey] = useState(0)
  const [selectedProduct, setSelectedProduct] = useState<ApiProduct | null>(null)
  const [comparedProducts, setComparedProducts] = useState<ApiProduct[]>([])
  const [compareMessage, setCompareMessage] = useState('')

  useEffect(() => {
    let active = true
    const loadLinkedProduct = async () => {
      const rawId = new URLSearchParams(window.location.search).get('product')
      const id = rawId ? Number(rawId) : NaN
      if (!Number.isInteger(id) || id < 1) {
        if (active) setSelectedProduct(null)
        return
      }
      try {
        const product = await queryClient.fetchQuery(productQueries.byId(id))
        if (active) setSelectedProduct(product)
      } catch {
        if (active) setSelectedProduct(null)
      }
    }
    void loadLinkedProduct()
    window.addEventListener('popstate', loadLinkedProduct)
    return () => {
      active = false
      window.removeEventListener('popstate', loadLinkedProduct)
    }
  }, [queryClient])
  const [watchlist, setWatchlist] = useState<number[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('worthly-watchlist') || '[]') as unknown
      return Array.isArray(saved)
        ? saved.filter((id): id is number => typeof id === 'number' && Number.isInteger(id))
        : []
    } catch {
      return []
    }
  })
  const [legacyWatchlist] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('worthly-watchlist') || '[]') as unknown
      const oldNames = Array.isArray(saved)
        ? saved.filter((item): item is string => typeof item === 'string')
        : []
      const pending = JSON.parse(
        localStorage.getItem('worthly-watchlist-legacy') || '[]',
      ) as unknown
      const pendingNames = Array.isArray(pending)
        ? pending.filter((item): item is string => typeof item === 'string')
        : []
      return Array.from(new Set([...oldNames, ...pendingNames]))
    } catch {
      return []
    }
  })
  const [watchlistReady, setWatchlistReady] = useState(false)
  const [legacyMigrationAttempted, setLegacyMigrationAttempted] = useState(false)

  async function unlockAdmin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setAdminChecking(true)
    setAdminAccessError('')

    try {
      const response = await fetch(apiUrl('/api/admin/verify'), {
        headers: { Authorization: `Bearer ${adminTokenInput}` },
      })

      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.detail || 'Admin authentication failed.')
      }

      setAdminToken(adminTokenInput)
      setAdminTokenInput('')
    } catch (error) {
      setAdminAccessError(error instanceof Error ? error.message : 'Unable to verify admin access.')
    } finally {
      setAdminChecking(false)
    }
  }

  async function refreshProducts() {
    const requestId = ++catalogueRequestRef.current
    try {
      setApiLoading(true)
      setApiError('')

      const [data, categories] = await Promise.all([
        queryClient.fetchQuery({
          ...productQueries.list({
            search: activeSearch,
            limit: 50,
            offset: 0,
            ...(selectedDatabaseCategory !== 'All' ? { category: selectedDatabaseCategory } : {}),
            sortBy: apiSort,
          }),
          staleTime: 0,
        }),
        queryClient.fetchQuery(productQueries.categories()),
      ])
      if (requestId !== catalogueRequestRef.current) return
      setApiProducts(data)
      setHasMoreProducts(data.length === 50)
      setAvailableCategories(categories)
    } catch (error) {
      if (requestId === catalogueRequestRef.current) {
        setApiError(error instanceof Error ? error.message : 'Unable to load products')
      }
    } finally {
      if (requestId === catalogueRequestRef.current) setApiLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    const requestId = ++catalogueRequestRef.current

    async function loadProducts() {
      try {
        setApiLoading(true)
        setApiError('')

        const [data, categories] = await Promise.all([
          queryClient.fetchQuery(
            productQueries.list({
              search: initialSearch,
              limit: 50,
              offset: 0,
              ...(initialCategory !== 'All' ? { category: initialCategory } : {}),
              sortBy: initialSort,
            }),
          ),
          queryClient.fetchQuery(productQueries.categories()),
        ])

        if (!cancelled && requestId === catalogueRequestRef.current) {
          setApiProducts(data)
          setHasMoreProducts(data.length === 50)
          setAvailableCategories(categories)
          if (initialSearch) {
            setSearchMessage(
              `Searching connected marketplaces and Worthly’s catalogue for "${initialSearch}"`,
            )
          }
        }
      } catch (error) {
        if (!cancelled && requestId === catalogueRequestRef.current) {
          setApiError(error instanceof Error ? error.message : 'Unable to load products')
        }
      } finally {
        if (!cancelled && requestId === catalogueRequestRef.current) {
          setApiLoading(false)
        }
      }
    }

    loadProducts()

    return () => {
      cancelled = true
    }
  }, [initialSearch, initialCategory, initialSort, queryClient])

  function openProduct(product: ApiProduct) {
    const url = new URL(window.location.href)
    url.searchParams.set('product', String(product.id))
    window.history.pushState({}, '', url)
    setSelectedProduct(product)
  }

  function closeProduct() {
    const url = new URL(window.location.href)
    url.searchParams.delete('product')
    window.history.replaceState({}, '', url)
    setSelectedProduct(null)
  }

  function toggleWatchlist(productId: number) {
    setWatchlist((current) =>
      current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId],
    )
  }

  function toggleCompare(product: ApiProduct) {
    setComparedProducts((current) => {
      const next = toggleComparedProduct(current, product)
      if (next.length === current.length && !current.some((item) => item.id === product.id)) {
        setCompareMessage('Compare up to four products at a time.')
        return current
      }
      setCompareMessage('')
      return next
    })
  }

  useEffect(() => {
    if (legacyMigrationAttempted) return
    if (legacyWatchlist.length === 0) {
      queueMicrotask(() => {
        setWatchlistReady(true)
        setLegacyMigrationAttempted(true)
      })
      return
    }

    let cancelled = false
    async function migrateLegacyWatchlist() {
      try {
        const migrated = await Promise.all(
          legacyWatchlist.map(async (name) => {
            try {
              const matches = await queryClient.fetchQuery(
                productQueries.list({ search: name, limit: 10 }),
              )
              return matches.find((product) => product.name === name)?.id ?? null
            } catch {
              return null
            }
          }),
        )
        if (!cancelled) {
          setWatchlist((current) =>
            Array.from(
              new Set([...current, ...migrated.filter((id): id is number => id !== null)]),
            ),
          )
        }
      } finally {
        if (!cancelled) {
          queueMicrotask(() => {
            setWatchlistReady(true)
            setLegacyMigrationAttempted(true)
          })
        }
      }
    }

    void migrateLegacyWatchlist()
    return () => {
      cancelled = true
    }
  }, [legacyMigrationAttempted, legacyWatchlist, queryClient])

  useEffect(() => {
    try {
      persistRecentSearches(window.localStorage, recentSearches)
    } catch {
      // Recent searches remain available in memory for this session.
    }
  }, [recentSearches])

  useEffect(() => {
    try {
      persistRecentlyViewed(window.localStorage, recentlyViewedIds)
    } catch {
      // Recently viewed history remains available in memory for this session.
    }
  }, [recentlyViewedIds])

  useEffect(() => {
    if (selectedProduct) {
      setRecentlyViewedIds((current) => addRecentlyViewedProduct(current, selectedProduct.id))
    }
  }, [selectedProduct])

  useEffect(() => {
    if (!watchlistReady) return
    try {
      persistWatchlist(window.localStorage, watchlist, legacyWatchlist)
    } catch {
      // Access to localStorage itself can be blocked by browser privacy settings.
    }
  }, [watchlist, legacyWatchlist, watchlistReady])

  useEffect(() => {
    let cancelled = false
    async function loadRecentProducts() {
      if (recentlyViewedIds.length === 0) {
        setRecentlyViewedProducts([])
        return
      }
      const results = await Promise.all(recentlyViewedIds.map(async (id) => {
        try {
          return await queryClient.fetchQuery(productQueries.byId(id))
        } catch {
          return null
        }
      }))
      if (!cancelled) {
        setRecentlyViewedProducts(results.filter((product): product is ApiProduct => product !== null))
      }
    }
    void loadRecentProducts()
    return () => { cancelled = true }
  }, [recentlyViewedIds, queryClient])

  useEffect(() => {
    let cancelled = false
    async function loadSavedProducts() {
      if (watchlist.length === 0) {
        setWatchlistProducts([])
        return
      }
      const results = await Promise.all(
        watchlist.map(async (id) => {
          try {
            return await queryClient.fetchQuery(productQueries.byId(id))
          } catch {
            return null
          }
        }),
      )
      if (!cancelled) {
        const unique = new Map<number, ApiProduct>()
        results.forEach((product) => {
          if (product) unique.set(product.id, product)
        })
        setWatchlistProducts(Array.from(unique.values()))
      }
    }
    void loadSavedProducts()
    return () => {
      cancelled = true
    }
  }, [watchlist, queryClient])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
  }, [darkMode])

  const toggleTheme = useCallback(() => {
    setDarkMode((current) => {
      const next = !current
      try {
        localStorage.setItem('worthly-theme', next ? 'dark' : 'light')
      } catch {
        // The selected theme still applies for this session without storage.
      }
      return next
    })
  }, [])

  const runSearch = useCallback(
    async (query: string, category = selectedDatabaseCategory, sortBy = apiSort) => {
      const requestId = ++catalogueRequestRef.current
      const normalizedQuery = query.trim()
      setSearchRequestId((current) => current + 1)
      setApiLoading(true)
      setLoadingMoreProducts(false)
      setApiError('')

      try {
        const data = await queryClient.fetchQuery(
          productQueries.list({
            search: normalizedQuery,
            limit: 50,
            offset: 0,
            ...(category !== 'All' ? { category } : {}),
            sortBy,
          }),
        )
        if (requestId !== catalogueRequestRef.current) return
        setApiProducts(data)
        setHasMoreProducts(data.length === 50)
        setActiveSearch(normalizedQuery)
        setSelectedDatabaseCategory(category)
        setApiSort(sortBy)
        const url = new URL(window.location.href)
        if (normalizedQuery) url.searchParams.set('q', normalizedQuery)
        else url.searchParams.delete('q')
        if (category !== 'All') url.searchParams.set('category', category)
        else url.searchParams.delete('category')
        if (sortBy !== 'name') url.searchParams.set('sort', sortBy)
        else url.searchParams.delete('sort')
        window.history.replaceState({}, '', url)
        setSearchMessage(
          normalizedQuery
            ? `Searching connected marketplaces and Worthly’s catalogue for "${normalizedQuery}"`
            : 'Showing all products.',
        )
      } catch (error) {
        if (requestId === catalogueRequestRef.current) {
          setApiError(error instanceof Error ? error.message : 'Unable to search products')
        }
      } finally {
        if (requestId === catalogueRequestRef.current) setApiLoading(false)
      }
    },
    [apiSort, selectedDatabaseCategory, queryClient],
  )

  const handleSortChange = useCallback(
    (value: string | null) => {
      if (value !== null) void runSearch(activeSearch, selectedDatabaseCategory, value)
    },
    [activeSearch, selectedDatabaseCategory, runSearch],
  )

  const handleCategoryChange = useCallback(
    (value: string | null) => {
      if (value !== null) void runSearch(activeSearch, value, apiSort)
    },
    [activeSearch, apiSort, runSearch],
  )

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setRecentSearches((current) => addRecentSearch(current, search))
    void runSearch(search)
  }

  async function loadMoreProducts() {
    if (apiLoading || !hasMoreProducts) return

    const requestId = catalogueRequestRef.current
    setLoadingMoreProducts(true)
    setApiError('')
    try {
      const nextPage = await queryClient.fetchQuery(
        productQueries.list({
          search: activeSearch,
          limit: 50,
          offset: apiProducts.length,
          ...(selectedDatabaseCategory !== 'All' ? { category: selectedDatabaseCategory } : {}),
          sortBy: apiSort,
        }),
      )
      if (requestId !== catalogueRequestRef.current) return
      setApiProducts((current) => {
        const existingIds = new Set(current.map((product) => product.id))
        const uniqueNextPage = nextPage.filter((product) => !existingIds.has(product.id))
        return [...current, ...uniqueNextPage]
      })
      setHasMoreProducts(nextPage.length === 50)
    } catch (error) {
      if (requestId === catalogueRequestRef.current) {
        setApiError(error instanceof Error ? error.message : 'Unable to load more products')
      }
    } finally {
      if (requestId === catalogueRequestRef.current) setLoadingMoreProducts(false)
    }
  }

  const sortedApiProducts = apiProducts
  const databaseCategories = ['All', ...availableCategories]

  const navigation = [
    { label: 'Explore', href: '#explore' },
    { label: 'Products', href: '#products' },
    ...(recentlyViewedProducts.length > 0 ? [{ label: 'Recently viewed', href: '#recently-viewed' }] : []),
    { label: 'Compare', href: '#compare' },
    { label: 'Watchlist', href: '#watchlist' },
    { label: 'Price Alerts', href: '#price-alerts' },
    { label: 'Admin', href: '#admin' },
  ]

  if (selectedProduct) {
    return (
      <div className="min-h-screen bg-(--background) text-(--foreground)">
        <Suspense
          fallback={
            <div
              className="text-muted-foreground mx-auto max-w-7xl px-5 py-16 text-sm"
              role="status"
            >
              Loading product details…
            </div>
          }
        >
          <ProductDetails
            product={selectedProduct}
            onBack={closeProduct}
            saved={watchlist.includes(selectedProduct.id)}
            onToggleSaved={() => toggleWatchlist(selectedProduct.id)}
          />
        </Suspense>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-(--background) text-(--foreground) transition-colors duration-200">
      <header className="border-border text-foreground sticky top-0 z-50 border-b bg-white/95 shadow-sm backdrop-blur-xl dark:border-white/10 dark:bg-[#101c2c]/95 dark:text-white">
        <div className="mx-auto flex h-[68px] max-w-7xl items-center justify-between px-5 lg:px-8">
          <a href="#" className="flex items-center gap-2">
            <div className="bg-primary flex h-10 w-10 items-center justify-center rounded-xl text-lg font-bold text-[#06251b] shadow-sm">
              W
            </div>
            <span className="text-[22px] font-semibold tracking-tight">
              Worthly<span className="text-primary">.</span>
            </span>
          </a>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
            {navigation.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="hover:text-primary text-sm font-medium text-slate-600 transition-colors dark:text-slate-300 dark:hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            <Button
              variant="ghost"
              onClick={toggleTheme}
              className="rounded-xl border border-(--border) p-2.5 transition hover:bg-(--background)"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={darkMode}
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </Button>
            <Button
              onClick={() =>
                document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' })
              }
            >
              Get started
            </Button>
          </div>

          <div className="flex items-center gap-2 md:hidden">
            <Button
              variant="ghost"
              onClick={toggleTheme}
              className="hover:bg-muted rounded-lg border border-(--border) p-2 transition"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={darkMode}
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </Button>
            <Button
              variant="ghost"
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              className="rounded-lg border border-(--border) p-2"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-primary-navigation"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </Button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="mobile-primary-navigation"
            aria-label="Mobile navigation"
            className="border-border text-foreground border-t bg-white px-5 py-4 md:hidden dark:border-white/10 dark:bg-[#101c2c] dark:text-white"
          >
            {navigation.map((item) => (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="hover:text-primary block py-3 text-sm font-medium text-slate-600 dark:text-slate-300 dark:hover:text-white"
              >
                {item.label}
              </a>
            ))}
          </nav>
        )}
      </header>

      <main>
        <section className="border-border text-foreground relative isolate overflow-hidden border-b bg-[linear-gradient(115deg,#f8fafc_0%,#eff6f5_58%,#ecfdf5_100%)] dark:bg-[linear-gradient(115deg,#101c2c_0%,#142b3d_58%,#0d3b31_100%)] dark:text-white">
          <div className="pointer-events-none absolute -top-36 -right-24 h-[34rem] w-[34rem] rounded-full bg-emerald-300/35 blur-3xl dark:bg-emerald-300/25" />
          <div className="pointer-events-none absolute top-20 right-[28%] h-64 w-64 rounded-full bg-sky-200/45 blur-3xl dark:bg-emerald-500/10" />
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 py-12 sm:py-16 lg:grid-cols-[1fr_1fr] lg:px-8 lg:py-20">
            <div className="relative z-10">
              <Badge
                variant="outline"
                className="mb-6 gap-2 rounded-full border-emerald-700/20 bg-emerald-50 px-3 py-1.5 text-emerald-800 dark:border-white/20 dark:bg-white/10 dark:text-emerald-300"
              >
                <ShieldCheck size={14} /> Built for Canada · Compare Canadian retailers
              </Badge>
              <h1 className="max-w-2xl text-4xl leading-[1.04] font-bold tracking-[-0.055em] sm:text-6xl lg:text-[4.45rem]">
                Know the price.
                <br />
                Know the value.
                <br />
                <span className="text-primary">Buy smarter.</span>
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-slate-600 sm:text-lg dark:text-slate-300">
                Compare prices across Canadian retailers, track deals, and find the best value — all
                in one place.
              </p>
              <form
                onSubmit={handleSearch}
                className="group mt-7 flex max-w-2xl flex-col gap-2 rounded-2xl border border-emerald-700/20 bg-white p-2 text-slate-900 shadow-xl ring-1 shadow-slate-900/10 ring-emerald-900/5 transition-all duration-200 focus-within:border-emerald-500/70 focus-within:ring-4 focus-within:ring-emerald-400/15 sm:flex-row dark:border-emerald-300/30 dark:bg-[#0b1c2e] dark:text-white dark:shadow-slate-950/30 dark:ring-white/5 dark:focus-within:border-emerald-300/70"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3">
                  <Search size={21} className="shrink-0 text-emerald-700 dark:text-emerald-300" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search products (e.g. RTX 5070, iPhone 16...)"
                    className="h-12 min-w-0 border-0 bg-transparent px-0 text-center text-base font-medium text-slate-900 shadow-none placeholder:text-center placeholder:text-slate-500 focus-visible:ring-0 focus-visible:ring-offset-0 dark:text-white dark:placeholder:text-slate-400"
                    aria-label="Search Worthly products"
                  />
                  {search && (
                    <Button
                      variant="ghost"
                      type="button"
                      onClick={() => {
                        setSearch('')
                        void runSearch('')
                      }}
                      className="hover:bg-muted shrink-0 rounded-lg p-2 text-slate-500 transition hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white dark:focus-visible:outline-emerald-300"
                      aria-label="Clear search and show all products"
                    >
                      <X size={16} />
                    </Button>
                  )}
                </div>
                <Button
                  type="submit"
                  size="lg"
                  className="h-12 rounded-xl bg-emerald-400 px-8 font-semibold text-[#06251b] shadow-md shadow-emerald-950/20 transition hover:bg-emerald-300 hover:text-[#06251b]"
                >
                  Search <ArrowRight size={17} />
                </Button>
              </form>
              {searchMessage && (
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300" role="status">
                  {searchMessage}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="mr-1 font-semibold text-slate-800 dark:text-slate-200">
                  Popular:
                </span>
                {['RTX 5070', 'iPhone 16', 'PS5', 'Wireless headphones'].map((term) => (
                  <Button
                    variant="ghost"
                    key={term}
                    onClick={() => {
                      setSearch(term)
                      setRecentSearches((current) => addRecentSearch(current, term))
                      void runSearch(term)
                    }}
                    className="rounded-full border border-emerald-800/15 bg-white/80 px-3 py-1.5 font-medium text-slate-700 shadow-sm transition hover:border-emerald-500/50 hover:bg-emerald-50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 dark:border-emerald-200/20 dark:bg-[#0b1c2e]/65 dark:text-slate-200 dark:hover:border-emerald-300/70 dark:hover:bg-emerald-400/15 dark:hover:text-emerald-100"
                  >
                    {term}
                  </Button>
                ))}
              </div>
              {recentSearches.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="mr-1 font-semibold text-slate-800 dark:text-slate-200">Recent:</span>
                  {recentSearches.map((term) => (
                    <Button
                      key={term}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSearch(term)
                        void runSearch(term)
                      }}
                      className="h-8 rounded-full border-emerald-800/15 bg-white/70 px-3 text-slate-700 hover:border-emerald-500/50 hover:bg-emerald-50 dark:border-emerald-200/20 dark:bg-[#0b1c2e]/65 dark:text-slate-200 dark:hover:bg-emerald-400/15"
                    >
                      {term}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setRecentSearches([])}
                    className="h-8 px-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  >
                    Clear
                  </Button>
                </div>
              )}
            </div>
            <div className="relative mx-auto w-full max-w-xl">
              <div className="absolute inset-4 rounded-[3rem] bg-emerald-300/30 blur-3xl" />
              <div className="relative grid grid-cols-2 gap-3 sm:gap-4">
                <div className="col-span-2 flex items-center justify-between rounded-2xl border border-white/70 bg-white/90 px-4 py-3 text-slate-900 shadow-lg backdrop-blur dark:border-white/10 dark:bg-slate-900/90 dark:text-slate-100">
                  <div>
                    <p className="text-primary text-xs font-semibold tracking-[0.16em] uppercase">
                      Worthly marketplace
                    </p>
                    <p className="mt-1 text-sm font-semibold">One place to compare value</p>
                  </div>
                  <Badge className="rounded-full">CAD · Canada</Badge>
                </div>
                {apiProducts.slice(0, 3).map((product, index) => (
                  <Button
                    variant="ghost"
                    key={product.id}
                    type="button"
                    onClick={() => openProduct(product)}
                    className={`group focus-visible:outline-primary relative flex min-h-40 flex-col items-center justify-center overflow-hidden rounded-3xl border border-white/70 bg-white/90 p-4 text-center text-slate-900 shadow-xl shadow-slate-900/[0.07] transition hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 dark:border-white/10 dark:bg-slate-900/90 dark:text-slate-100 ${index === 0 ? 'row-span-2 min-h-72' : ''}`}
                  >
                    {product.image_url ? (
                      <img
                        src={product.image_url}
                        alt={product.name}
                        loading="lazy"
                        decoding="async"
                        className="h-32 w-full object-contain transition-transform group-hover:scale-105"
                      />
                    ) : (
                      <Package size={42} className="text-primary/60" />
                    )}
                    <span className="mt-3 line-clamp-2 text-xs font-semibold">{product.name}</span>
                    <span className="text-muted-foreground mt-1 text-[11px]">
                      Explore product <ArrowUpRight size={12} className="inline" />
                    </span>
                  </Button>
                ))}
                {apiLoading && apiProducts.length === 0 && (
                  <div
                    className="col-span-2 grid grid-cols-2 gap-3"
                    role="status"
                    aria-label="Loading featured products"
                  >
                    <span className="sr-only">Loading featured products…</span>
                    <div className="row-span-2 flex min-h-72 animate-pulse flex-col items-center justify-center gap-4 rounded-3xl border border-white/70 bg-white/75 p-5 shadow-xl dark:border-white/10 dark:bg-slate-900/75">
                      <div className="h-36 w-full rounded-2xl bg-slate-200/80 dark:bg-slate-700/70" />
                      <div className="h-3 w-3/4 rounded-full bg-slate-200/80 dark:bg-slate-700/70" />
                      <div className="h-3 w-1/2 rounded-full bg-slate-200/80 dark:bg-slate-700/70" />
                    </div>
                    <div className="flex min-h-40 animate-pulse flex-col items-center justify-center gap-3 rounded-3xl border border-white/70 bg-white/75 p-4 shadow-xl dark:border-white/10 dark:bg-slate-900/75">
                      <div className="h-20 w-full rounded-xl bg-slate-200/80 dark:bg-slate-700/70" />
                      <div className="h-3 w-4/5 rounded-full bg-slate-200/80 dark:bg-slate-700/70" />
                    </div>
                    <div className="flex min-h-40 animate-pulse flex-col items-center justify-center gap-3 rounded-3xl border border-white/70 bg-white/75 p-4 shadow-xl dark:border-white/10 dark:bg-slate-900/75">
                      <div className="h-20 w-full rounded-xl bg-slate-200/80 dark:bg-slate-700/70" />
                      <div className="h-3 w-3/4 rounded-full bg-slate-200/80 dark:bg-slate-700/70" />
                    </div>
                  </div>
                )}
                {!apiLoading && apiProducts.length === 0 && (
                  <div className="col-span-2 flex min-h-64 items-center justify-center rounded-3xl border border-white/70 bg-white/90 p-8 text-center text-slate-900 shadow-xl dark:border-white/10 dark:bg-slate-900/90 dark:text-slate-100">
                    <div>
                      <div className="bg-primary/10 text-primary mx-auto flex h-16 w-16 items-center justify-center rounded-2xl">
                        <Search size={30} />
                      </div>
                      <p className="mt-4 text-lg font-semibold">
                        {apiError ? 'Catalogue preview unavailable' : 'Find your next great deal'}
                      </p>
                      <p className="text-muted-foreground mt-2 max-w-xs text-sm">
                        {apiError
                          ? 'The catalogue could not be reached right now. You can still search connected retailers above.'
                          : 'Search live offers across connected Canadian retailers and Worthly’s growing catalogue.'}
                      </p>
                    </div>
                  </div>
                )}
                <div className="col-span-2 flex items-center gap-3 rounded-2xl border border-emerald-900/10 bg-white/90 p-4 text-slate-900 shadow-xl shadow-slate-900/10 dark:border-0 dark:bg-[#0b1c2e] dark:text-white dark:shadow-xl">
                  <div className="rounded-xl bg-emerald-400/15 p-2.5 text-emerald-300">
                    <ShieldCheck size={22} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold">Shop with confidence</p>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                      Know the price. Know the value. Buy smarter.
                    </p>
                  </div>
                  <span className="ml-auto text-2xl">🇨🇦</span>
                </div>
              </div>
            </div>
          </div>
          <div id="products">
            <Suspense
              fallback={
                <div
                  className="text-muted-foreground mx-auto max-w-7xl px-5 pb-6 text-sm"
                  role="status"
                >
                  Loading unified marketplace search…
                </div>
              }
            >
              <UnifiedMarketplaceSearch
                key={searchRequestId}
                query={activeSearch}
                catalogueProducts={apiProducts}
                catalogueLoading={apiLoading}
                catalogueError={apiError}
                savedProductIds={watchlist}
                onToggleSaved={toggleWatchlist}
                comparingProductIds={comparedProducts.map((product) => product.id)}
                onToggleCompare={toggleCompare}
                onOpenProduct={openProduct}
              />
            </Suspense>
          </div>
        </section>

        <section className="border-border bg-card border-b">
          <div className="mx-auto max-w-7xl px-5 py-6 lg:px-8">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold tracking-tight">Explore categories</h2>
              <a
                href="#catalogue-browser"
                className="text-primary text-xs font-semibold hover:underline"
              >
                Browse catalogue <ArrowRight size={13} className="inline" />
              </a>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
              {availableCategories.slice(0, 8).map((category) => (
                <Button
                  variant="ghost"
                  key={category}
                  type="button"
                  aria-pressed={selectedDatabaseCategory === category}
                  onClick={() => {
                    setSearch('')
                    void runSearch('', category)
                    document
                      .getElementById('catalogue-browser')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }}
                  className={`group focus-visible:outline-ring flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border px-3 py-4 text-center transition hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 ${selectedDatabaseCategory === category ? 'border-primary bg-primary/[0.08] shadow-sm' : 'border-border/80 bg-background hover:border-primary/40 hover:bg-primary/[0.04]'}`}
                >
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${selectedDatabaseCategory === category ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary group-hover:bg-primary group-hover:text-primary-foreground'}`}
                  >
                    <Package size={19} />
                  </span>
                  <span className="text-xs leading-4 font-semibold">{category}</span>
                  {selectedDatabaseCategory === category && (
                    <span className="text-primary text-[10px] font-medium">Selected</span>
                  )}
                </Button>
              ))}
              {availableCategories.length === 0 && (
                <p className="border-border bg-background text-muted-foreground col-span-full rounded-xl border border-dashed p-5 text-sm">
                  Categories will appear here as products are added to Worthly’s catalogue.
                </p>
              )}
            </div>
          </div>
        </section>

        {recentlyViewedProducts.length > 0 && (
          <section id="recently-viewed" className="border-border bg-muted/20 scroll-mt-24 border-b">
            <div className="mx-auto max-w-7xl px-5 py-8 lg:px-8">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-primary text-xs font-semibold tracking-[0.16em] uppercase">Pick up where you left off</p>
                  <h2 className="mt-1 text-xl font-semibold tracking-tight">Recently viewed</h2>
                  <p className="text-muted-foreground mt-1 text-sm">Your latest product visits, saved on this device.</p>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setRecentlyViewedIds([])}>Clear history</Button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {recentlyViewedProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    saved={watchlist.includes(product.id)}
                    onToggleSaved={() => toggleWatchlist(product.id)}

                    comparing={comparedProducts.some((item) => item.id === product.id)}

                    onToggleCompare={() => toggleCompare(product)}
                    onView={() => openProduct(product)}
                  />
                ))}
              </div>
            </div>
          </section>
        )}

        {activeSearch.trim().length < 2 && (
          <section
            id="catalogue-browser"
            aria-busy={apiLoading}
            className="mx-auto max-w-7xl scroll-mt-24 px-5 py-12 lg:px-8"
          >
            <div className="mb-6">
              <p className="text-primary mb-2 text-xs font-semibold tracking-[0.16em] uppercase">
                Worthly catalogue
              </p>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight">Explore the catalogue</h2>
                  <p className="text-muted-foreground mt-1 text-sm">
                    Find a product, narrow the results, then open it to compare recorded retailer
                    offers.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={refreshProducts}
                  disabled={apiLoading}
                  className="h-9 rounded-xl"
                >
                  <RefreshCw size={14} className={apiLoading ? 'animate-spin' : ''} />
                  {apiLoading ? 'Refreshing' : 'Refresh'}
                </Button>
              </div>
            </div>

            <p className="text-muted-foreground mt-2 text-sm">
              Compare products from Worthly's growing retailer catalogue.
            </p>

            {apiLoading && apiProducts.length === 0 && (
              <div role="status" className="mb-5" aria-label="Loading catalogue products">
                <p className="text-muted-foreground mb-3 text-sm">Updating catalogue…</p>
                <div
                  className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  aria-hidden="true"
                >
                  {Array.from({ length: 4 }, (_, index) => (
                    <div
                      key={index}
                      className="border-border/80 bg-card overflow-hidden rounded-2xl border"
                    >
                      <div className="bg-muted/60 h-44 animate-pulse" />
                      <div className="space-y-3 p-4">
                        <div className="bg-muted h-4 w-4/5 animate-pulse rounded" />
                        <div className="bg-muted h-3 w-2/5 animate-pulse rounded" />
                        <div className="bg-muted h-9 w-28 animate-pulse rounded-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {apiError && (
              <p
                role="alert"
                className="border-destructive/30 bg-destructive/5 text-destructive mb-5 rounded-xl border p-4 text-sm"
              >
                {apiError}
              </p>
            )}

            {!apiLoading && !apiError && sortedApiProducts.length === 0 && (
              <p className="rounded-xl border border-(--border) p-6 text-sm text-(--muted)">
                No Worthly catalogue matches yet. Live offers from connected retailers appear above.
              </p>
            )}

            <div className="border-border/80 bg-card mb-6 rounded-2xl border p-4 shadow-sm sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal size={17} className="text-primary" />
                    <h3 className="text-sm font-semibold tracking-tight">Refine catalogue</h3>
                  </div>
                  <p className="text-muted-foreground mt-1.5 text-sm">
                    Showing {sortedApiProducts.length}{' '}
                    {sortedApiProducts.length === 1 ? 'product' : 'products'}
                    {hasMoreProducts ? ' · More results available' : ' · End of results'}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:items-end">
                  <div className="grid min-w-0 gap-1.5">
                    <Label
                      htmlFor="catalogue-category"
                      className="text-muted-foreground text-xs font-medium"
                    >
                      Category
                    </Label>
                    <Select value={selectedDatabaseCategory} onValueChange={handleCategoryChange}>
                      <SelectTrigger
                        id="catalogue-category"
                        aria-label="Filter products by category"
                        className="bg-background h-10 w-full min-w-0 rounded-xl sm:min-w-[190px] lg:w-[210px]"
                      >
                        <SelectValue placeholder="All categories" />
                      </SelectTrigger>
                      <SelectContent>
                        {databaseCategories.map((category) => (
                          <SelectItem key={category} value={category}>
                            {category === 'All' ? 'All categories' : category}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid min-w-0 gap-1.5">
                    <Label
                      htmlFor="catalogue-sort"
                      className="text-muted-foreground text-xs font-medium"
                    >
                      Sort by
                    </Label>
                    <Select value={apiSort} onValueChange={handleSortChange}>
                      <SelectTrigger
                        id="catalogue-sort"
                        aria-label="Sort catalogue products"
                        className="bg-background h-10 w-full min-w-0 rounded-xl sm:min-w-[170px] lg:w-[190px]"
                      >
                        <SelectValue placeholder="Sort products" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="name">Alphabetical (A–Z)</SelectItem>
                        <SelectItem value="category">Category</SelectItem>
                        <SelectItem value="newest">Newest first</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {(activeSearch || selectedDatabaseCategory !== 'All') && (
                <div className="border-border/70 mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
                  <span className="text-muted-foreground mr-1 text-xs font-medium">
                    Active filters
                  </span>
                  {activeSearch && (
                    <Badge variant="secondary" className="max-w-full rounded-full px-3 py-1">
                      <span className="truncate">Search: {activeSearch}</span>
                    </Badge>
                  )}
                  {selectedDatabaseCategory !== 'All' && (
                    <Badge variant="secondary" className="rounded-full px-3 py-1">
                      Category: {selectedDatabaseCategory}
                    </Badge>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ml-auto h-8 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                    onClick={() => {
                      setSearch('')
                      void runSearch('', 'All', apiSort)
                    }}
                  >
                    Clear filters
                    <X size={14} />
                  </Button>
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {sortedApiProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  saved={watchlist.includes(product.id)}
                  onToggleSaved={() => toggleWatchlist(product.id)}

                  comparing={comparedProducts.some((item) => item.id === product.id)}

                  onToggleCompare={() => toggleCompare(product)}
                  onView={() => openProduct(product)}
                />
              ))}
              {loadingMoreProducts &&
                Array.from({ length: 4 }, (_, index) => (
                  <div
                    key={`loading-more-${index}`}
                    aria-hidden="true"
                    className="border-border/80 bg-card overflow-hidden rounded-2xl border"
                  >
                    <div className="bg-muted/60 h-44 animate-pulse" />
                    <div className="space-y-3 p-4">
                      <div className="bg-muted h-4 w-4/5 animate-pulse rounded" />
                      <div className="bg-muted h-3 w-2/5 animate-pulse rounded" />
                      <div className="bg-muted h-9 w-28 animate-pulse rounded-lg" />
                    </div>
                  </div>
                ))}
            </div>

            {hasMoreProducts && (
              <div className="mt-8 flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void loadMoreProducts()}
                  disabled={loadingMoreProducts || apiLoading}
                  className="min-w-44 rounded-xl"
                >
                  {loadingMoreProducts ? 'Loading more…' : 'Load more products'}
                </Button>
              </div>
            )}
          </section>
        )}

        <section
          id="compare"
          className="border-border bg-muted/40 scroll-mt-24 border-y px-5 py-12"
        >
          <div className="mx-auto max-w-7xl lg:px-8">
            <div className="border-border bg-card mb-6 rounded-2xl border p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-primary text-xs font-semibold tracking-[0.14em] uppercase">Side-by-side research</p>
                  <h2 className="mt-1 text-xl font-semibold tracking-tight">Compare catalogue products</h2>
                  <p className="text-muted-foreground mt-1 text-sm">Select up to four products to compare their catalogue details.</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{comparedProducts.length}/4 selected</Badge>
                  {comparedProducts.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => { setComparedProducts([]); setCompareMessage('') }}>Clear</Button>}
                </div>
              </div>
              {compareMessage && <p className="text-destructive mt-3 text-sm" role="status">{compareMessage}</p>}
              {comparedProducts.length === 0 ? (
                <p className="text-muted-foreground mt-4 rounded-xl border border-dashed p-5 text-sm">Choose “Compare” on catalogue cards to build a side-by-side product comparison.</p>
              ) : (
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-border border-b">
                        <th scope="col" className="text-muted-foreground w-36 px-3 py-3 text-xs font-semibold">Product detail</th>
                        {comparedProducts.map((product) => (
                          <th scope="col" key={product.id} className="min-w-40 px-3 py-3 align-top">
                            <div className="flex items-start justify-between gap-2">
                              <span className="line-clamp-3 font-semibold">{product.name}</span>
                              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${product.name} from comparison`} onClick={() => toggleCompare(product)}><X size={14} /></Button>
                            </div>
                            <Button type="button" variant="link" size="sm" className="mt-1 h-auto px-0" onClick={() => openProduct(product)}>View offers</Button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {([
                        ['Brand', comparedProducts.map((product) => product.brand || 'Not listed')],
                        ['Category', comparedProducts.map((product) => product.category || 'Not listed')],
                        ['Model number', comparedProducts.map((product) => product.model_number || 'Not listed')],
                        ['Description', comparedProducts.map((product) => product.description || 'Not listed')],
                      ] as const).map(([label, values]) => (
                        <tr key={label} className="border-border border-b last:border-0">
                          <th scope="row" className="text-muted-foreground px-3 py-3 text-xs font-semibold">{label}</th>
                          {values.map((value, index) => <td key={comparedProducts[index].id} className="px-3 py-3 align-top text-sm">{value}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
          <div className="mx-auto grid max-w-7xl gap-5 lg:grid-cols-2 lg:px-8">
            <div
              data-testid="price-intelligence-card"
              className="border-border bg-card text-card-foreground overflow-hidden rounded-2xl border p-6 shadow-sm sm:p-8"
            >
              <div className="flex items-center gap-3">
                <div className="bg-primary/10 text-primary rounded-xl p-2.5">
                  <TrendingDown size={24} />
                </div>
                <div>
                  <p className="text-lg font-bold">Price intelligence</p>
                  <p className="text-muted-foreground text-sm">
                    Understand the price before you buy.
                  </p>
                </div>
              </div>
              <div className="border-border bg-muted/40 mt-8 rounded-xl border p-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-muted-foreground text-xs font-semibold tracking-[0.14em] uppercase">
                      Price intelligence
                    </p>
                    <p className="mt-1 text-xl font-semibold">Make every price count</p>
                  </div>
                  <Badge variant="secondary">Real data only</Badge>
                </div>
                <p className="text-muted-foreground mt-4 text-sm leading-6">
                  Worthly builds price history from recorded retailer offers. Open a product to see
                  its actual price observations when enough data is available.
                </p>
                <a
                  href="#products"
                  className="text-primary hover:text-primary/80 mt-4 inline-flex items-center gap-2 text-sm font-semibold transition"
                >
                  Explore product prices <ArrowRight size={15} />
                </a>
              </div>
              <ul className="text-muted-foreground mt-5 grid gap-2 text-sm sm:grid-cols-2">
                <li>
                  <Check size={15} className="text-primary mr-2 inline" /> Price history charts
                </li>
                <li>
                  <Check size={15} className="text-primary mr-2 inline" /> Deal intelligence
                </li>
                <li>
                  <Check size={15} className="text-primary mr-2 inline" /> Price notifications
                </li>
                <li>
                  <Check size={15} className="text-primary mr-2 inline" /> Smart watchlists
                </li>
              </ul>
              <a
                href="#products"
                className="border-border hover:bg-muted/60 mt-6 inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition"
              >
                Explore price history <ArrowRight size={15} />
              </a>
            </div>
            <div className="border-border bg-card rounded-2xl border p-6 shadow-sm sm:p-8">
              <div className="flex items-center gap-3">
                <div className="bg-primary/10 text-primary rounded-xl p-2.5">
                  <ShieldCheck size={25} />
                </div>
                <div>
                  <p className="text-lg font-bold">Compare retailers</p>
                  <p className="text-muted-foreground text-sm">
                    Compare item prices and review delivery costs before checkout.
                  </p>
                </div>
              </div>
              <div className="border-border mt-7 overflow-hidden rounded-xl border">
                <div className="border-border bg-muted/60 grid grid-cols-[1.1fr_.9fr] border-b px-4 py-3 text-xs font-semibold">
                  <span>What matters</span>
                  <span>What Worthly shows</span>
                </div>
                {['Item price', 'Shipping', 'Availability', 'Product details'].map(
                  (label, index) => (
                    <div
                      key={label}
                      className="border-border grid grid-cols-[1.1fr_.9fr] items-center border-b px-4 py-3 text-sm last:border-0"
                    >
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-medium">
                        {
                          [
                            'Compare by currency',
                            'Shown when provided; otherwise unknown',
                            'In-stock status',
                            'Matched catalogue product',
                          ][index]
                        }
                      </span>
                    </div>
                  ),
                )}
              </div>
              <p className="text-muted-foreground mt-4 text-xs leading-5">
                Worthly currently ranks item prices, not total delivered costs. Shipping may be
                unavailable or address-dependent; always confirm the final amount at checkout.
              </p>
              <Button
                className="mt-5 w-full"
                onClick={() =>
                  document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' })
                }
              >
                Compare products <ArrowRight size={16} />
              </Button>
            </div>
          </div>
        </section>

        <section
          id="explore"
          className="mx-auto max-w-7xl scroll-mt-24 px-5 py-16 text-center lg:px-8"
        >
          <p className="text-primary mb-3 text-sm font-semibold tracking-widest uppercase">
            The smarter way to shop
          </p>
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Buy with confidence.
          </h2>
          <p className="mx-auto mt-4 max-w-xl leading-7 text-(--muted)">
            We're building a better way for Canadians to research purchases, compare retailers, and
            recognize genuine value.
          </p>
        </section>
      </main>

      <Suspense
        fallback={
          <div className="text-muted-foreground mx-auto max-w-7xl px-5 py-6 text-sm" role="status">
            Loading price alerts…
          </div>
        }
      >
        <PriceAlerts
          products={[
            ...apiProducts,
            ...watchlistProducts.filter(
              (saved) => !apiProducts.some((item) => item.id === saved.id),
            ),
          ]}
        />
      </Suspense>

      <section id="watchlist" className="border-border bg-muted/25 scroll-mt-24 border-y">
        <div className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-primary text-xs font-semibold tracking-[0.16em] uppercase">
                Your saved products
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight">Your watchlist</h2>
              <p className="text-muted-foreground mt-2 max-w-xl text-sm leading-6">
                Keep the products you are considering in one place, then return to compare their
                latest available offers.
              </p>
            </div>
            <Badge variant="secondary" className="rounded-full px-3 py-1.5">
              {watchlist.length} {watchlist.length === 1 ? 'saved item' : 'saved items'}
            </Badge>
          </div>

          {watchlist.length === 0 ? (
            <div className="border-border bg-card rounded-2xl border border-dashed px-6 py-12 text-center">
              <div className="bg-primary/10 text-primary mx-auto flex h-12 w-12 items-center justify-center rounded-2xl">
                <Bookmark size={23} />
              </div>
              <h3 className="mt-4 text-base font-semibold">Your watchlist is ready when you are</h3>
              <p className="text-muted-foreground mx-auto mt-2 max-w-md text-sm leading-6">
                Save products from the catalogue using the bookmark icon. They’ll be collected here
                for quick access.
              </p>
              <Button
                className="mt-5"
                onClick={() =>
                  document.getElementById('products')?.scrollIntoView({ behavior: 'smooth' })
                }
              >
                Explore products <ArrowRight size={15} />
              </Button>
            </div>
          ) : watchlistProducts.length > 0 ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {watchlistProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  saved={watchlist.includes(product.id)}
                  onToggleSaved={() => toggleWatchlist(product.id)}

                  comparing={comparedProducts.some((item) => item.id === product.id)}

                  onToggleCompare={() => toggleCompare(product)}
                  onView={() => openProduct(product)}
                />
              ))}
            </div>
          ) : (
            <div className="border-border bg-card text-muted-foreground rounded-2xl border p-6 text-sm">
              Your saved products are being refreshed from the catalogue. If a product is no longer
              available, it may not appear here.
            </div>
          )}
        </div>
      </section>

      <section id="admin" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-10 lg:px-8">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-primary text-xs font-semibold tracking-[0.16em] uppercase">
              Management
            </p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight">Worthly admin workspace</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Manage the product catalogue, retailer offers, and incoming feeds.
            </p>
          </div>
          <Badge variant="outline">Private access</Badge>
        </div>
        {!adminToken ? (
          <form
            onSubmit={unlockAdmin}
            className="border-border bg-card rounded-2xl border p-6 shadow-sm"
          >
            <h3 className="text-xl font-bold">Administrator access</h3>
            <p className="mt-1 text-sm text-(--muted)">
              Catalogue management is restricted. Enter your private admin token to unlock these
              tools for this browser session.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <Input
                type="password"
                autoComplete="current-password"
                value={adminTokenInput}
                onChange={(event) => setAdminTokenInput(event.target.value)}
                placeholder="Admin token"
                className="min-w-0 flex-1 rounded-xl border border-(--border) bg-(--background) p-3"
                required
              />
              <Button
                type="submit"
                disabled={adminChecking}
                className="rounded-xl px-5 py-3 font-semibold disabled:opacity-50"
              >
                {adminChecking ? 'Verifying...' : 'Unlock admin tools'}
              </Button>
            </div>
            {adminAccessError && (
              <p role="alert" className="mt-3 text-sm text-red-500">
                {adminAccessError}
              </p>
            )}
          </form>
        ) : (
          <>
            <div className="mb-4 flex items-center justify-between">
              <p className="text-primary text-sm font-semibold">
                Admin tools unlocked for this session
              </p>
              <Button
                variant="ghost"
                onClick={() => setAdminToken('')}
                className="text-sm font-semibold text-(--muted) hover:text-red-500"
              >
                Lock admin tools
              </Button>
            </div>
            <Suspense
              fallback={
                <div
                  className="border-border bg-card text-muted-foreground rounded-2xl border p-5 text-sm"
                  role="status"
                >
                  Loading admin tools…
                </div>
              }
            >
              <CatalogueHealth adminToken={adminToken} refreshKey={healthRefreshKey} />
              <CatalogueDuplicateReview adminToken={adminToken} refreshKey={healthRefreshKey} />
              <AffiliateClickAnalytics adminToken={adminToken} refreshKey={healthRefreshKey} />
              <EbaySearch
                adminToken={adminToken}
                onImported={() => {
                  void refreshProducts()
                  setHealthRefreshKey((current) => current + 1)
                }}
              />
              <AddProduct
                adminToken={adminToken}
                onProductAdded={(newProduct) => {
                  setApiProducts((currentProducts) => [newProduct, ...currentProducts])
                  void queryClient.invalidateQueries({ queryKey: productQueryKeys.lists() })
                  void queryClient.invalidateQueries({ queryKey: productQueryKeys.categories })
                }}
              />

              <section className="py-2">
                <RetailerManager adminToken={adminToken} />
              </section>

              <section className="py-2">
                <AddProductPrice adminToken={adminToken} />
              </section>

              <section className="py-2">
                <RakutenFeedImport
                  adminToken={adminToken}
                  onImported={() => {
                    void refreshProducts()
                    setHealthRefreshKey((current) => current + 1)
                  }}
                />
              </section>
            </Suspense>
          </>
        )}
      </section>

      <footer className="border-t border-(--border) bg-(--surface)">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-8 sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <div>
            <a href="#" className="text-xl font-bold tracking-tight">
              worthly<span className="text-primary">.</span>
            </a>
            <p className="mt-1 text-xs text-(--muted)">
              Know the price. Know the value. Buy smarter.
            </p>
          </div>
          <p className="max-w-xl text-xs leading-5 text-(--muted)">
            Worthly may earn a commission from eligible purchases through retailer links. This does
            not change the item prices shown. © {new Date().getFullYear()} Worthly. Built for
            smarter shopping in Canada.
          </p>
        </div>
      </footer>
    </div>
  )
}

export default App
