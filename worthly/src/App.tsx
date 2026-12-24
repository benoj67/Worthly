
import { useEffect, useState } from 'react'
import ProductDetails from './ProductDetails'
import ProductCard from './ProductCard'
import { Button } from './components/ui/button'
import { Badge } from './components/ui/badge'
import { Input } from './components/ui/input'
import { getProducts, getProductCategories } from './api/products'
import type { ApiProduct } from './api/products'
import PriceAlerts from './PriceAlerts'
import AddProduct from './AddProduct'
import RetailerManager from './RetailerManager'
import AddProductPrice from './AddProductPrice'
import RakutenFeedImport from './RakutenFeedImport'
import CatalogueHealth from './CatalogueHealth'
import EbaySearch from './EbaySearch'
import LiveEbaySearch from './LiveEbaySearch'
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Check,
  Menu,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  TrendingDown,
  X,
  Bookmark,
} from 'lucide-react'



function App() {
  const [darkMode, setDarkMode] = useState(() => {
    return localStorage.getItem('worthly-theme') === 'dark'
  })
  
  const [search, setSearch] = useState('')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [searchMessage, setSearchMessage] = useState('')
  const [selectedDatabaseCategory, setSelectedDatabaseCategory] = useState('All')
  const [apiSort, setApiSort] = useState('name')
  const [activeSearch, setActiveSearch] = useState('')
  const [searchRequestId, setSearchRequestId] = useState(0)
  const [apiProducts, setApiProducts] = useState<ApiProduct[]>([])
  const [apiLoading, setApiLoading] = useState(true)
  const [hasMoreProducts, setHasMoreProducts] = useState(false)
  const [availableCategories, setAvailableCategories] = useState<string[]>([])
  const [watchlistProducts, setWatchlistProducts] = useState<ApiProduct[]>([])
  const [apiError, setApiError] = useState('')
  const [adminTokenInput, setAdminTokenInput] = useState('')
  const [adminToken, setAdminToken] = useState('')
  const [adminAccessError, setAdminAccessError] = useState('')
  const [adminChecking, setAdminChecking] = useState(false)
  const [healthRefreshKey, setHealthRefreshKey] = useState(0)
  const [selectedProduct, setSelectedProduct] = useState<ApiProduct | null>(null)
  const [watchlist, setWatchlist] = useState<string[]>(() => {
  const saved = localStorage.getItem('worthly-watchlist')
  return saved ? JSON.parse(saved) : []
})

async function unlockAdmin(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault()
  setAdminChecking(true)
  setAdminAccessError('')

  try {
    const response = await fetch('https://worthly-api.onrender.com/api/admin/verify', {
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
  try {
    setApiLoading(true)
    setApiError('')

    const [data, categories] = await Promise.all([
      getProducts(activeSearch, 50, 0, selectedDatabaseCategory === 'All' ? undefined : selectedDatabaseCategory, apiSort),
      getProductCategories(),
    ])
    setApiProducts(data)
    setHasMoreProducts(data.length === 50)
    setAvailableCategories(categories)
  } catch (error) {
    setApiError(
      error instanceof Error
        ? error.message
        : 'Unable to load products'
    )
  } finally {
    setApiLoading(false)
  }
}

useEffect(() => {
  let cancelled = false

  async function loadProducts() {
    try {
      setApiLoading(true)
      setApiError('')

      const [data, categories] = await Promise.all([getProducts(), getProductCategories()])

      if (!cancelled) {
        setApiProducts(data)
        setHasMoreProducts(data.length === 50)
        setAvailableCategories(categories)
      }
    } catch (error) {
      if (!cancelled) {
        setApiError(
          error instanceof Error
            ? error.message
            : 'Unable to load products'
        )
      }
    } finally {
      if (!cancelled) {
        setApiLoading(false)
      }
    }
  }

  loadProducts()

  return () => {
    cancelled = true
  }
}, [])


function toggleWatchlist(productName: string) {
  setWatchlist((current) =>
    current.includes(productName)
      ? current.filter((name) => name !== productName)
      : [...current, productName]
  )
}


useEffect(() => {
  localStorage.setItem('worthly-watchlist', JSON.stringify(watchlist))
}, [watchlist])

useEffect(() => {
  let cancelled = false
  async function loadSavedProducts() {
    if (watchlist.length === 0) {
      setWatchlistProducts([])
      return
    }
    const results = await Promise.all(
      watchlist.map(async (name) => {
        try {
          const matches = await getProducts(name, 10, 0)
          return matches.find((product) => product.name === name) ?? null
        } catch {
          return null
        }
      })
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
  return () => { cancelled = true }
}, [watchlist])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
    localStorage.setItem('worthly-theme', darkMode ? 'dark' : 'light')
  }, [darkMode])

  
async function runSearch(
  query: string,
  category = selectedDatabaseCategory,
  sortBy = apiSort
) {
  const normalizedQuery = query.trim()
  setActiveSearch(normalizedQuery)
  setSearchRequestId((current) => current + 1)
  setApiLoading(true)
  setApiError('')

  try {
    const data = await getProducts(normalizedQuery, 50, 0, category === 'All' ? undefined : category, sortBy)
    setApiProducts(data)
    setHasMoreProducts(data.length === 50)
    setActiveSearch(normalizedQuery)
    setSelectedDatabaseCategory(category)
    setApiSort(sortBy)
    setSearchMessage(
      normalizedQuery
        ? `Searching live eBay Canada and Worthly’s catalogue for "${normalizedQuery}"`
        : 'Showing all products.'
    )
  } catch (error) {
    setApiError(error instanceof Error ? error.message : 'Unable to search products')
  } finally {
    setApiLoading(false)
  }
}

function handleSearch(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault()
  void runSearch(search)
}

async function loadMoreProducts() {
  if (apiLoading || !hasMoreProducts) return

  setApiLoading(true)
  setApiError('')
  try {
    const nextPage = await getProducts(activeSearch, 50, apiProducts.length, selectedDatabaseCategory === 'All' ? undefined : selectedDatabaseCategory, apiSort)
    setApiProducts((current) => [...current, ...nextPage])
    setHasMoreProducts(nextPage.length === 50)
  } catch (error) {
    setApiError(error instanceof Error ? error.message : 'Unable to load more products')
  } finally {
    setApiLoading(false)
  }
}

const sortedApiProducts = apiProducts
const databaseCategories = ['All', ...availableCategories]

  const navigation = [
    { label: 'Explore', href: '#explore' },
    { label: 'Products', href: '#products' },
    { label: 'Compare', href: '#compare' },
    { label: 'Watchlist', href: '#watchlist' },
    { label: 'Price Alerts', href: '#price-alerts' },
    { label: 'Admin', href: '#admin' },
    { label: 'Admin', href: '#admin' },
  ]

if (selectedProduct) {
  return (
    <div className="min-h-screen bg-(--background) text-(--foreground)">
      <ProductDetails
        product={selectedProduct}
        onBack={() => setSelectedProduct(null)}
      />
    </div>
  )
}

  return (
    <div className="min-h-screen bg-(--background) text-(--foreground) transition-colors duration-200">
      <header className="sticky top-0 z-50 border-b border-border/80 bg-background/90 backdrop-blur-xl">
        <div className="mx-auto flex h-[68px] max-w-7xl items-center justify-between px-5 lg:px-8">
          <a href="#" className="flex items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#10213d] text-lg font-bold text-white shadow-sm">
              W
            </div>
            <span className="text-[22px] font-semibold tracking-tight">Worthly<span className="text-primary">.</span></span>
          </a>

          <nav className="hidden items-center gap-7 md:flex">
            {navigation.map((item) => (
              <a key={item.label} href={item.href} className="text-sm font-medium text-muted-foreground transition-colors hover:text-primary">
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="rounded-xl border border-(--border) p-2.5 transition hover:bg-(--background)"
              aria-label="Toggle colour theme"
            >
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <Button onClick={() => document.getElementById("products")?.scrollIntoView({ behavior: "smooth" })}>Get started</Button>
          </div>

          <div className="flex items-center gap-2 md:hidden">
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="rounded-lg border border-(--border) p-2"
              aria-label="Toggle colour theme"
            >
              {darkMode ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="rounded-lg border border-(--border) p-2"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="border-t border-(--border) px-5 py-4 md:hidden">
            {navigation.map((item) => (
              <a
                key={item.label}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="block py-3 text-sm font-medium text-(--muted)"
              >
                {item.label}
              </a>
            ))}
          </nav>
        )}
      </header>

      <main>
        <section className="relative isolate overflow-hidden border-b border-border bg-[radial-gradient(ellipse_at_top_right,var(--accent),transparent_55%)]">
          <div className="pointer-events-none absolute -left-48 top-10 h-[28rem] w-[28rem] rounded-full bg-primary/10 blur-3xl" />
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-14 sm:py-20 lg:grid-cols-[1.05fr_.95fr] lg:px-8 lg:py-24">
            <div className="relative">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-background/80 px-3 py-1.5 text-xs font-semibold text-primary shadow-sm">
                <ShieldCheck size={14} /> Built for smarter shopping in Canada
              </div>
              <h1 className="max-w-2xl text-4xl font-semibold leading-[1.08] tracking-[-0.055em] sm:text-6xl lg:text-[4.35rem]">
                The right price is only <span className="text-primary">half the story.</span>
              </h1>
              <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">
                Search live Canadian listings, compare retailers, and understand what a product is really worth before you buy.
              </p>
              <form onSubmit={handleSearch} className="mt-8 flex max-w-2xl flex-col gap-2 rounded-2xl border border-border bg-card p-2 shadow-xl shadow-slate-950/[0.07] sm:flex-row">
                <div className="flex min-w-0 flex-1 items-center gap-3 px-3">
                  <Search size={20} className="shrink-0 text-muted-foreground" />
                  <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search products, brands, model numbers or barcode" className="h-12 min-w-0 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" aria-label="Search Worthly products" />
                </div>
                <Button type="submit" size="lg" className="h-12 rounded-xl px-7">Search prices <ArrowRight size={17} /></Button>
              </form>
              {searchMessage && <p className="mt-3 text-sm text-muted-foreground" role="status">{searchMessage}</p>}
              <div className="mt-5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="mr-1">Trending searches</span>
                {['Graphics cards', 'Laptops', 'Smartphones', 'Monitors'].map((term) => (
                  <button key={term} onClick={() => { setSearch(term); void runSearch(term) }} className="rounded-full border border-border bg-background/70 px-3 py-1.5 font-medium transition hover:border-primary/40 hover:text-primary">{term}</button>
                ))}
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-2"><ShieldCheck size={15} className="text-primary" /> Canadian marketplace</span>
                <span className="inline-flex items-center gap-2"><TrendingDown size={15} className="text-primary" /> Price intelligence</span>
                <span className="inline-flex items-center gap-2"><Bell size={15} className="text-primary" /> Watchlists & alerts</span>
              </div>
            </div>
            <div className="relative mx-auto w-full max-w-xl">
              <div className="absolute -inset-5 rounded-[2rem] bg-primary/10 blur-2xl" />
              <div className="relative overflow-hidden rounded-3xl border border-border bg-card p-5 shadow-2xl shadow-slate-950/10 sm:p-7">
                <div className="flex items-center justify-between border-b border-border pb-4">
                  <div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Worthly price intelligence</p><p className="mt-1 text-lg font-semibold tracking-tight">A clearer view of value</p></div>
                  <Badge variant="secondary" className="rounded-full px-3">Canada · CAD</Badge>
                </div>
                <div className="mt-5 rounded-2xl bg-muted/60 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3"><div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><Search size={21}/></div><div><p className="text-sm font-semibold">One search. More context.</p><p className="text-xs text-muted-foreground">Live listings + product catalogue</p></div></div>
                    <ArrowUpRight size={18} className="text-muted-foreground"/>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-border p-4"><p className="text-xs text-muted-foreground">Retailer comparison</p><p className="mt-2 text-xl font-semibold">Side by side</p><p className="mt-1 text-xs text-muted-foreground">Current offers, availability & shipping</p></div>
                  <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4"><p className="text-xs text-primary">Price intelligence</p><p className="mt-2 text-xl font-semibold">Know the trend</p><p className="mt-1 text-xs text-muted-foreground">History, averages & deal context</p></div>
                </div>
                <div className="mt-4 flex items-center gap-3 rounded-2xl bg-[#10213d] p-4 text-white">
                  <div className="rounded-xl bg-white/10 p-2.5 text-emerald-300"><Check size={20}/></div>
                  <div><p className="text-sm font-semibold">Buy with better information</p><p className="mt-0.5 text-xs text-slate-300">Know the price. Know the value. Buy smarter.</p></div>
                </div>
                <p className="mt-4 text-center text-[11px] text-muted-foreground">Illustrative product experience · live prices appear in search results</p>
              </div>
            </div>
          </div>
        </section>

        <section className="border-b border-border bg-card">
          <div className="mx-auto grid max-w-7xl gap-4 px-5 py-5 sm:grid-cols-3 lg:px-8">
            <div className="flex items-center gap-3 rounded-xl px-3 py-2"><div className="rounded-xl bg-primary/10 p-2.5 text-primary"><TrendingDown size={19}/></div><div><p className="text-sm font-semibold">Compare real offers</p><p className="text-xs text-muted-foreground">See retailers side by side</p></div></div>
            <div className="flex items-center gap-3 rounded-xl px-3 py-2"><div className="rounded-xl bg-primary/10 p-2.5 text-primary"><ShieldCheck size={19}/></div><div><p className="text-sm font-semibold">Understand the price</p><p className="text-xs text-muted-foreground">Use history and deal context</p></div></div>
            <div className="flex items-center gap-3 rounded-xl px-3 py-2"><div className="rounded-xl bg-primary/10 p-2.5 text-primary"><Bookmark size={19}/></div><div><p className="text-sm font-semibold">Keep products close</p><p className="text-xs text-muted-foreground">Save items and set target prices</p></div></div>
          </div>
        </section>

        <LiveEbaySearch key={searchRequestId} query={activeSearch} />

        
<section id="products" className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
  <div className="mb-7">
    <p className="mb-2 text-sm font-semibold uppercase tracking-widest text-[#16a36a]">
      Connected to PostgreSQL
    </p>
    <section id="admin" className="mx-auto max-w-7xl px-5 py-10 lg:px-8">
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Management</p><h2 className="mt-1 text-2xl font-semibold tracking-tight">Worthly admin workspace</h2><p className="mt-1 text-sm text-muted-foreground">Manage the product catalogue, retailer offers, and incoming feeds.</p></div><Badge variant="outline">Private access</Badge></div>
  {!adminToken ? (
    <form onSubmit={unlockAdmin} className="rounded-2xl border border-border bg-card p-6 shadow-sm">
      <h3 className="text-xl font-bold">Administrator access</h3>
      <p className="mt-1 text-sm text-(--muted)">Catalogue management is restricted. Enter your private admin token to unlock these tools for this browser session.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input
          type="password"
          autoComplete="current-password"
          value={adminTokenInput}
          onChange={(event) => setAdminTokenInput(event.target.value)}
          placeholder="Admin token"
          className="min-w-0 flex-1 rounded-xl border border-(--border) bg-(--background) p-3"
          required
        />
        <Button type="submit" disabled={adminChecking} className="rounded-xl px-5 py-3 font-semibold disabled:opacity-50">
          {adminChecking ? 'Verifying...' : 'Unlock admin tools'}
        </button>
      </div>
      {adminAccessError && <p role="alert" className="mt-3 text-sm text-red-500">{adminAccessError}</p>}
    </form>
  ) : (
    <>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm font-semibold text-[#16a36a]">Admin tools unlocked for this session</p>
        <button onClick={() => setAdminToken('')} className="text-sm font-semibold text-(--muted) hover:text-red-500">Lock admin tools</button>
      </div>
  <CatalogueHealth adminToken={adminToken} refreshKey={healthRefreshKey} />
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
      setApiProducts((currentProducts) => [
        newProduct,
        ...currentProducts,
      ])
    }}
     />

    <section className="mx-auto max-w-7xl px-5 py-10 lg:px-8">
      <RetailerManager adminToken={adminToken} />
    </section>

    <section className="mx-auto max-w-7xl px-5 py-10 lg:px-8">
      <AddProductPrice adminToken={adminToken} />
    </section>

    <section className="mx-auto max-w-7xl px-5 py-10 lg:px-8">
      <RakutenFeedImport
        adminToken={adminToken}
        onImported={() => {
          void refreshProducts()
          setHealthRefreshKey((current) => current + 1)
        }}
      />
    </section>
    </>
  )}
    </section>

   <div className="flex flex-wrap items-center justify-between gap-3">
  <h2 className="text-2xl font-bold">
    Explore the catalogue
  </h2>

  <div className="flex items-center gap-3">
    <button
      onClick={refreshProducts}
      disabled={apiLoading}
      className="rounded-xl border border-(--border) px-4 py-2 text-sm font-semibold transition hover:border-[#16a36a] disabled:opacity-50"
    >
      {apiLoading ? 'Refreshing...' : 'Refresh products'}
    </button>

    <span className="rounded-full bg-[#16a36a]/10 px-4 py-2 text-sm font-semibold text-[#16a36a]">
      {apiProducts.length} loaded
    </span>
  </div>
</div>

    <p className="mt-2 text-sm text-(--muted)">
      Compare products from Worthly's growing retailer catalogue.
    </p>
  </div>

  {apiLoading && (
    <p className="text-sm text-(--muted)">
      Loading products...
    </p>
  )}

  {apiError && (
    <p className="text-sm text-red-500">
      {apiError}
    </p>
  )}

  {!apiLoading && !apiError && sortedApiProducts.length === 0 && (
    <p className="rounded-xl border border-(--border) p-6 text-sm text-(--muted)">
      No Worthly catalogue matches yet. Live eBay Canada listings for your search appear above.
    </p>
  )}

<div className="mb-5">
 <select
  value={selectedDatabaseCategory}
  onChange={(event) => void runSearch(activeSearch, event.target.value, apiSort)}
    className="rounded-xl border border-(--border) bg-(--surface) px-4 py-2 text-sm outline-none"
  >
    {databaseCategories.map((category) => (
      <option key={category} value={category}>
        {category === 'All' ? 'All categories' : category}
      </option>
    ))}
  </select>
</div>

  <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
  <div className="flex items-center gap-3">
  <p className="text-sm text-(--muted)">
    Showing {sortedApiProducts.length} products
  </p>

  {activeSearch && (
    <button
      onClick={() => {
        setSearch('')
        void runSearch('')
      }}
      className="text-sm font-semibold text-[#16a36a] hover:underline"
    >
      Clear search
    </button>
  )}
</div>

  <select
    value={apiSort}
    onChange={(event) => void runSearch(activeSearch, selectedDatabaseCategory, event.target.value)}
    className="rounded-xl border border-(--border) bg-(--surface) px-4 py-2 text-sm outline-none"
  >
    <option value="name">Alphabetical</option>
    <option value="category">Category</option>
    <option value="newest">Newest first</option>
  </select>
</div>

<div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
  {sortedApiProducts.map((product) => (
    <ProductCard
      key={product.id}
      product={product}
      saved={watchlist.includes(product.name)}
      onToggleSaved={() => toggleWatchlist(product.name)}
      onView={() => setSelectedProduct(product)}
    />
  ))}
</div>

{hasMoreProducts && (
  <div className="mt-8 flex justify-center">
    <button
      onClick={() => void loadMoreProducts()}
      disabled={apiLoading}
      className="rounded-xl border border-(--border) px-6 py-3 text-sm font-semibold transition hover:border-[#16a36a] disabled:opacity-50"
    >
      {apiLoading ? 'Loading...' : 'Load more products'}
    </button>
  </div>
)}
</section>
        <section id="compare" className="border-y border-border bg-[#10213d] px-5 py-20 text-white">
          <div className="mx-auto max-w-7xl lg:px-8">
            <div className="grid items-center gap-10 md:grid-cols-2">
              <div>
                <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-[#34d399]">More than price tracking</p>
                <h2 className="text-3xl font-bold leading-tight sm:text-4xl">A lower price doesn't always mean a better deal.</h2>
                <p className="mt-5 max-w-lg leading-7 text-slate-300">
                  Worthly is being built to look beyond the advertised discount. Compare prices, understand historical trends, and make more confident buying decisions.
                </p>
                <a href="#explore" className="mt-8 inline-flex items-center gap-2 rounded-xl bg-[#16a36a] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#128456]">
                  Discover Worthly <ArrowRight size={17} />
                </a>
              </div>

              <div className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 shadow-2xl shadow-black/10 sm:p-8">
                <div className="flex items-center justify-between border-b border-white/10 pb-5">
                  <div>
                    <p className="text-sm text-slate-300">Worthly deal intelligence</p>
                    <p className="mt-1 text-xl font-semibold">Example analysis</p>
                  </div>
                  <div className="rounded-xl bg-[#34d399]/10 p-3 text-[#34d399]"><Check size={23} /></div>
                </div>
                <div className="space-y-5 pt-6">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-300">Advertised price</span>
                    <span className="font-semibold">$899.99</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-300">Historical average</span>
                    <span className="font-semibold">$849.99</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-300">Historical low</span>
                    <span className="font-semibold">$799.99</span>
                  </div>
                  <div className="rounded-xl bg-[#34d399]/10 p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#34d399]">
                      <ArrowUpRight size={17} /> Example insight
                    </div>
                    <p className="mt-2 text-sm leading-6 text-slate-300">
                      This advertised price is above the example historical average. Waiting may be worthwhile.
                    </p>
                  </div>
                  <p className="text-xs text-slate-400">Illustrative figures only. Live eBay Canada listings are available through search; historical price intelligence will improve as the catalogue grows.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="explore" className="mx-auto max-w-7xl px-5 py-20 text-center lg:px-8">
          <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-[#16a36a]">The smarter way to shop</p>
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Buy with confidence.</h2>
          <p className="mx-auto mt-4 max-w-xl leading-7 text-(--muted)">
            We're building a better way for Canadians to research purchases, compare retailers, and recognize genuine value.
          </p>
        </section>
      </main>


      <PriceAlerts products={[...apiProducts, ...watchlistProducts.filter((saved) => !apiProducts.some((item) => item.id === saved.id))]} />

<section
  id="watchlist"
  className="mx-auto max-w-7xl px-5 py-16 lg:px-8"
>
  <div className="mb-8">
    <p className="text-sm font-semibold uppercase tracking-widest text-[#16a36a]">
      Your saved products
    </p>
    <h2 className="mt-2 text-3xl font-semibold tracking-tight">Your watchlist</h2>
    <p className="mt-2 text-sm text-(--muted)">
      Keep track of products you are interested in.
    </p>
  </div>

  {watchlist.length === 0 ? (
    <div className="rounded-2xl border border-dashed border-(--border) p-10 text-center">
      <Bookmark size={32} className="mx-auto text-(--muted)" />
      <p className="mt-4 font-semibold">Your watchlist is empty</p>
      <p className="mt-2 text-sm text-(--muted)">
        Save products to keep them organized here.
      </p>
    </div>
  ) : (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {watchlistProducts.map((product) => (
          <div
            key={product.name}
            className="rounded-2xl border border-(--border) bg-(--surface) p-5"
          >
            <h3 className="font-semibold">{product.name}</h3>
            <p className="mt-2 text-sm text-(--muted)">{product.brand || product.category}</p>

            <button
              onClick={() => setSelectedProduct(product)}
              className="mt-4 text-sm font-semibold text-[#16a36a]"
            >
              View details →
            </button>

            <button
              onClick={() => toggleWatchlist(product.name)}
              className="ml-5 text-sm text-(--muted) hover:text-red-500"
            >
              Remove
            </button>
          </div>
        ))}
    </div>
  )}
</section>

      <footer className="border-t border-(--border) bg-(--surface)">
        <div className="mx-auto flex max-w-7xl flex-col gap-5 px-5 py-8 sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <div>
            <a href="#" className="text-xl font-bold tracking-tight">worthly<span className="text-[#16a36a]">.</span></a>
            <p className="mt-1 text-xs text-(--muted)">Know the price. Know the value. Buy smarter.</p>
          </div>
          <p className="text-xs text-(--muted)">© {new Date().getFullYear()} Worthly. Built for smarter shopping in Canada.</p>
        </div>
      </footer>
    </div>
  )
}

export default App
