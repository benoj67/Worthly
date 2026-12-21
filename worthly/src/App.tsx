
import { useEffect, useState } from 'react'
import { products } from './data/products'
import ProductDetails from './ProductDetails'
import type { Product } from './data/products'
import { getProducts } from './api/products'
import type { ApiProduct } from './api/products'
import PriceAlerts from './PriceAlerts'
import AddProduct from './AddProduct'
import RetailerManager from './RetailerManager'
import AddProductPrice from './AddProductPrice'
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
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [selectedDatabaseCategory, setSelectedDatabaseCategory] = useState('All')
  const [apiSort, setApiSort] = useState('name')
  const [activeSearch, setActiveSearch] = useState('')
  const [apiProducts, setApiProducts] = useState<ApiProduct[]>([])
  const [apiLoading, setApiLoading] = useState(true)
  const [apiError, setApiError] = useState('')
  const [adminTokenInput, setAdminTokenInput] = useState('')
  const [adminToken, setAdminToken] = useState('')
  const [adminAccessError, setAdminAccessError] = useState('')
  const [adminChecking, setAdminChecking] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [selectedApiProduct, setSelectedApiProduct] = useState<ApiProduct | null>(null)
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

    const data = await getProducts(activeSearch)
    setApiProducts(data)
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

      const data = await getProducts(activeSearch)

      if (!cancelled) {
        setApiProducts(data)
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
}, [activeSearch])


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
    document.documentElement.classList.toggle('dark', darkMode)
    localStorage.setItem('worthly-theme', darkMode ? 'dark' : 'light')
  }, [darkMode])

  
function handleSearch(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault()
  setActiveSearch(search.trim())
  setSelectedCategory('All')
  setSearchMessage(
    search.trim()
      ? `Showing catalogue matches for "${search.trim()}"`
      : 'Showing all products.'
  )
}

const categories = [
  { name: 'All', icon: '✨', description: 'Everything worth exploring' },
  { name: 'Laptops', icon: '💻', description: 'Work and productivity' },
  { name: 'Smartphones', icon: '📱', description: 'Phones and accessories' },
  { name: 'Computers', icon: '🖥️', description: 'PCs and gaming hardware' },
]

const filteredProducts = products.filter((product) => {
  const matchesCategory =
    selectedCategory === 'All' || product.category === selectedCategory

  const matchesSearch =
    !activeSearch ||
    `${product.name} ${product.category} ${product.description}`
      .toLowerCase()
      .includes(activeSearch.toLowerCase())

  return matchesCategory && matchesSearch
})

const filteredApiProducts = apiProducts.filter((product) => {
const matchesCategory =
  selectedDatabaseCategory === 'All' ||
  product.category.toLowerCase() === selectedDatabaseCategory.toLowerCase()
          
  const matchesSearch =
    !activeSearch ||
    `${product.name} ${product.brand ?? ''} ${product.category} ${product.model_number ?? ''}`
      .toLowerCase()
      .includes(activeSearch.toLowerCase())

  return matchesCategory && matchesSearch
})

const databaseCategories = [
  'All',
  ...Array.from(
    new Set(apiProducts.map((product) => product.category))
  ).sort(),
]


const sortedApiProducts = [...filteredApiProducts].sort((a, b) => {
  if (apiSort === 'newest') {
    return b.id - a.id
  }

  if (apiSort === 'category') {
    return a.category.localeCompare(b.category)
  }

  return a.name.localeCompare(b.name)
})

  const navigation = [
    { label: 'Explore', href: '#explore' },
    { label: 'Deals', href: '#deals' },
    { label: 'Compare', href: '#compare' },
    { label: 'Watchlist', href: '#watchlist' },
    { label: 'Price Alerts', href: '#price-alerts' },
  ]

if (selectedProduct || selectedApiProduct) {
  return (
    <div className="min-h-screen bg-(--background) text-(--foreground)">
      <ProductDetails
        product={selectedApiProduct ?? selectedProduct!}
        onBack={() => {
          setSelectedProduct(null)
          setSelectedApiProduct(null)
        }}
      />
    </div>
  )
}

  return (
    <div className="min-h-screen bg-(--background) text-(--foreground) transition-colors duration-200">
      <header className="sticky top-0 z-50 border-b border-(--border) bg-(--surface)/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 lg:px-8">
          <a href="#" className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#16a36a] text-lg font-bold text-white">
              W
            </div>
            <span className="text-xl font-bold tracking-tight">worthly<span className="text-[#16a36a]">.</span></span>
          </a>

          <nav className="hidden items-center gap-8 md:flex">
            {navigation.map((item) => (
              <a key={item.label} href={item.href} className="text-sm font-medium text-(--muted) transition hover:text-(--foreground)">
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
            <button className="rounded-xl bg-[#16a36a] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#128456]">
              Get started
            </button>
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
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute -right-40 -top-40 h-96 w-96 rounded-full bg-[#16a36a]/10 blur-3xl" />
          <div className="pointer-events-none absolute -left-40 top-40 h-80 w-80 rounded-full bg-blue-500/5 blur-3xl" />

          <div className="relative mx-auto max-w-7xl px-5 pb-20 pt-20 text-center sm:pt-28 lg:px-8 lg:pb-28">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-[#16a36a]/20 bg-[#16a36a]/5 px-4 py-2 text-xs font-semibold text-[#16a36a]">
              <ShieldCheck size={15} />
              Smarter shopping starts here
            </div>

            <h1 className="mx-auto max-w-4xl text-4xl font-bold leading-tight tracking-tight sm:text-6xl lg:text-7xl">
              Know the price.
              <br />
              Know the <span className="text-[#16a36a]">value.</span>
              <br />
              Buy smarter.
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-base leading-7 text-(--muted) sm:text-lg">
              Compare Canadian prices, uncover genuine deals, and find out whether a product is really worth buying.
            </p>

            <form onSubmit={handleSearch} className="mx-auto mt-10 flex max-w-2xl flex-col gap-2 rounded-2xl border border-(--border) bg-(--surface) p-2 shadow-xl shadow-black/5 sm:flex-row">
              <div className="flex flex-1 items-center gap-3 px-3">
                <Search size={21} className="shrink-0 text-(--muted)" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search products, brands, or model numbers..."
                  className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-(--muted)"
                />
              </div>
              <button type="submit" className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#16a36a] px-7 text-sm font-semibold text-white transition hover:bg-[#128456]">
                Search <ArrowRight size={17} />
              </button>
            </form>

            {searchMessage && (
              <p className="mx-auto mt-3 max-w-2xl text-sm text-(--muted)" role="status">
                {searchMessage}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-(--muted)">
              <span>Popular searches:</span>
              {['Graphics cards', 'Laptops', 'Smartphones', 'Monitors'].map((term) => (
          <button
            key={term}
            onClick={() => {
            setSearch(term)
            setActiveSearch(term)
            setSelectedCategory('All')
            setSearchMessage(`Showing catalogue matches for "${term}"`)
          }}
          className="font-medium transition hover:text-[#16a36a]"
            >
          {term}
          </button>
            ))}
            </div>
          </div>
        </section>

        <section className="border-y border-(--border) bg-(--surface)">
          <div className="mx-auto grid max-w-7xl grid-cols-1 divide-y divide-(--border) px-5 sm:grid-cols-3 sm:divide-x sm:divide-y-0 lg:px-8">
            <div className="flex items-center gap-4 py-6 sm:px-6">
              <div className="rounded-xl bg-[#16a36a]/10 p-3 text-[#16a36a]"><TrendingDown size={22} /></div>
              <div>
                <p className="font-semibold">Real price history</p>
                <p className="mt-1 text-xs text-(--muted)">See how prices change over time</p>
              </div>
            </div>
            <div className="flex items-center gap-4 py-6 sm:px-6">
              <div className="rounded-xl bg-blue-500/10 p-3 text-blue-500"><ShieldCheck size={22} /></div>
              <div>
                <p className="font-semibold">Smarter deal analysis</p>
                <p className="mt-1 text-xs text-(--muted)">Spot discounts that aren't real deals</p>
              </div>
            </div>
            <div className="flex items-center gap-4 py-6 sm:px-6">
              <div className="rounded-xl bg-purple-500/10 p-3 text-purple-500"><Bell size={22} /></div>
              <div>
                <p className="font-semibold">Price drop alerts</p>
                <p className="mt-1 text-xs text-(--muted)">Know when prices fall</p>
              </div>
            </div>
          </div>
        </section>

        
<section className="mx-auto max-w-7xl px-5 pb-8 pt-12 lg:px-8">
  <div className="mb-7">
    <p className="mb-2 text-sm font-semibold uppercase tracking-widest text-[#16a36a]">
      Browse categories
    </p>
    <h2 className="text-2xl font-bold tracking-tight">
      What are you shopping for?
    </h2>
  </div>

  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
    {categories.map((category) => (
      <button
        key={category.name}
        onClick={() => {
          setSelectedCategory(category.name)
          setActiveSearch('')
          setSearch('')
          setSearchMessage('')
        }}
        className={`rounded-2xl border p-5 text-left transition hover:-translate-y-1 ${
          selectedCategory === category.name
            ? 'border-[#16a36a] bg-[#16a36a]/10'
            : 'border-(--border) bg-(--surface) hover:border-[#16a36a]/50'
        }`}
      >
        <span className="text-3xl">{category.icon}</span>
        <h3 className="mt-4 font-semibold">{category.name === 'All' ? 'All products' : category.name}</h3>
        <p className="mt-1 text-xs text-(--muted)">
          {category.description}
        </p>
      </button>
    ))}
  </div>
</section>
<section className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
  <div className="mb-7">
    <p className="mb-2 text-sm font-semibold uppercase tracking-widest text-[#16a36a]">
      Connected to PostgreSQL
    </p>
    <section className="mx-auto max-w-7xl px-5 py-10 lg:px-8">
  {!adminToken ? (
    <form onSubmit={unlockAdmin} className="rounded-2xl border border-(--border) bg-(--surface) p-6">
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
        <button type="submit" disabled={adminChecking} className="rounded-xl bg-[#16a36a] px-5 py-3 font-semibold text-white disabled:opacity-50">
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
    </>
  )}
    </section>

   <div className="flex flex-wrap items-center justify-between gap-3">
  <h2 className="text-2xl font-bold">
    Products in our database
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
      {apiProducts.length} products
    </span>
  </div>
</div>

    <p className="mt-2 text-sm text-(--muted)">
      Products retrieved directly from Worthly's backend.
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

  {!apiLoading && !apiError && filteredApiProducts.length === 0 && (
    <p className="rounded-xl border border-(--border) p-6 text-sm text-(--muted)">
      No database products found. Add products through the API documentation.
    </p>
  )}

<div className="mb-5">
 <select
  value={selectedDatabaseCategory}
  onChange={(event) => setSelectedDatabaseCategory(event.target.value)}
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
        setActiveSearch('')
        setSearchMessage('')
      }}
      className="text-sm font-semibold text-[#16a36a] hover:underline"
    >
      Clear search
    </button>
  )}
</div>

  <select
    value={apiSort}
    onChange={(event) => setApiSort(event.target.value)}
    className="rounded-xl border border-(--border) bg-(--surface) px-4 py-2 text-sm outline-none"
  >
    <option value="name">Alphabetical</option>
    <option value="category">Category</option>
    <option value="newest">Newest first</option>
  </select>
</div>

<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
  {sortedApiProducts.map((product) => (
      <article
        key={product.id}
        className="rounded-2xl border border-(--border) bg-(--surface) p-5"
      >
        <span className="rounded-full bg-(--background) px-3 py-1 text-xs text-(--muted)">
          {product.category}
        </span>

        <h3 className="mt-4 text-lg font-semibold">
          {product.name}
        </h3>
        
        <p className="mt-2 text-sm text-(--muted)">
          Category: {product.category}
        </p>

        <p className="mt-2 text-sm text-(--muted)">
          {product.brand || 'Brand not specified'}
        </p>

        <p className="mt-3 text-xs text-(--muted)">
          Product ID: {product.id}
        </p>

        <button
            onClick={() => {
            setSelectedProduct(null)
            setSelectedApiProduct(product)
        }}
        className="mt-4 w-full rounded-xl bg-[#16a36a] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#128456]"
        >
        View product details
        </button>

        {product.model_number && (
          <p className="mt-1 text-xs text-(--muted)">
            Model: {product.model_number}
          </p>
        )}

        <div className="mt-4 border-t border-(--border) pt-3">
          <span className="text-xs font-medium text-[#16a36a]">
            Retrieved from Worthly database
          </span>
        </div>
      </article>
    ))}
  </div>
</section>
        <section id="deals" className="mx-auto max-w-7xl px-5 py-20 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-[#16a36a]">Discover value</p>
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Explore popular products</h2>
              <p className="mt-3 text-(--muted)">A preview of the products Worthly will help you evaluate.</p>
            </div>
            <a href="#explore" className="inline-flex items-center gap-2 text-sm font-semibold text-[#16a36a]">
              Explore products <ArrowRight size={16} />
            </a>
          </div>

          <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => {
              const ProductIcon = product.icon
              return (
              
<article
  key={product.name}
  className="overflow-hidden rounded-2xl border border-(--border) bg-(--surface) p-5 transition hover:-translate-y-1 hover:shadow-xl hover:shadow-black/5"
>
  <div className="flex h-40 items-center justify-center rounded-xl bg-(--background)">
    <ProductIcon
      size={64}
      strokeWidth={1.2}
      className="text-(--muted)"
    />
  </div>

  <div className="mt-5 flex items-center justify-between gap-2">
    <span className="rounded-full bg-(--background) px-3 py-1 text-xs font-medium text-(--muted)">
      {product.category}
    </span>

    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
      product.dealScore >= 80
        ? 'bg-emerald-500/10 text-emerald-500'
        : product.dealScore >= 65
          ? 'bg-amber-500/10 text-amber-500'
          : 'bg-(--background) text-(--muted)'
    }`}>
      {product.dealScore >= 80
        ? 'Strong potential'
        : product.dealScore >= 65
          ? 'Fair potential'
          : 'Wait for a drop'}
    </span>
  </div>

  <h3 className="mt-4 text-lg font-semibold">{product.name}</h3>
  <button
  onClick={() => toggleWatchlist(product.name)}
  className="mt-3 flex items-center gap-2 text-sm font-semibold text-[#16a36a] hover:underline"
>
  <Bookmark
    size={17}
    fill={watchlist.includes(product.name) ? 'currentColor' : 'none'}
  />
  {watchlist.includes(product.name) ? 'Saved to watchlist' : 'Save to watchlist'}
</button>
  <button
  onClick={() => setSelectedProduct(product)}
  className="mt-5 w-full rounded-xl bg-[#16a36a] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#128456]"
>
  View product details
</button>
  <p className="mt-1 text-sm text-(--muted)">
    {product.description}
  </p>

  <div className="mt-5 flex items-center justify-between">
    <div>
      <p className="text-xs text-(--muted)">Example price</p>
      <p className="mt-1 text-2xl font-bold">{product.price}</p>
      <p className="mt-1 text-xs text-(--muted) line-through">
        {product.previousPrice}
      </p>
    </div>

    <div className="rounded-xl bg-(--background) p-3 text-center">
      <p className="text-2xl font-bold text-[#16a36a]">
        {product.dealScore}
      </p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-(--muted)">
        Worthly score
      </p>
      <p className="text-[10px] text-(--muted)">/ 100</p>
    </div>
  </div>

  <div className="mt-5 grid grid-cols-2 gap-3 border-t border-(--border) pt-4">
    <div>
      <p className="text-xs text-(--muted)">Historical average</p>
      <p className="mt-1 font-semibold">{product.historicalAverage}</p>
    </div>
    <div>
      <p className="text-xs text-(--muted)">Historical low</p>
      <p className="mt-1 font-semibold text-[#16a36a]">
        {product.allTimeLow}
      </p>
    </div>
  </div>

  <div className="mt-5">
    <div className="mb-3 flex items-center justify-between">
      <p className="text-xs font-semibold">Example price trend</p>
      <span className="text-xs text-(--muted)">8 data points</span>
    </div>

    <div className="flex h-12 items-end gap-1">
      {product.history.map((point, index) => (
        <div
          key={index}
          className="flex-1 rounded-t-sm bg-[#16a36a]/70 transition hover:bg-[#16a36a]"
          style={{ height: `${point}%` }}
        />
      ))}
    </div>
  </div>

  <div className="mt-5 border-t border-(--border) pt-3">
    <p className="text-xs text-(--muted)">
      Retailer: {product.retailer}
    </p>
    <p className="mt-2 text-[10px] text-(--muted)">
      Illustrative data only. Score and price history are not live or calculated from verified records.
    </p>
  </div>
</article>  
              )
            })}
{filteredProducts.length === 0 && (
  <div className="col-span-full rounded-2xl border border-(--border) bg-(--surface) px-6 py-12 text-center">
    <Search size={32} className="mx-auto text-(--muted)" />
    <h3 className="mt-4 font-semibold">No products found</h3>
    <p className="mt-2 text-sm text-(--muted)">
      Try another search or browse a different category.
    </p>
    <button
      onClick={() => {
        setSearch('')
        setActiveSearch('')
        setSelectedCategory('All')
        setSearchMessage('')
      }}
      className="mt-5 rounded-xl bg-[#16a36a] px-5 py-2.5 text-sm font-semibold text-white"
    >
      Clear filters
    </button>
  </div>
)}
          </div>
        </section>

        <section id="compare" className="bg-[#101c32] px-5 py-20 text-white">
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

              <div className="rounded-2xl border border-white/10 bg-white/5 p-6 sm:p-8">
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
                  <p className="text-xs text-slate-400">Illustrative figures only. No live product data is connected yet.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="explore" className="mx-auto max-w-7xl px-5 py-20 text-center lg:px-8">
          <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-[#16a36a]">The smarter way to shop</p>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Buy with confidence.</h2>
          <p className="mx-auto mt-4 max-w-xl leading-7 text-(--muted)">
            We're building a better way for Canadians to research purchases, compare retailers, and recognize genuine value.
          </p>
        </section>
      </main>


      <PriceAlerts products={products} />

<section
  id="watchlist"
  className="mx-auto max-w-7xl px-5 py-16 lg:px-8"
>
  <div className="mb-8">
    <p className="text-sm font-semibold uppercase tracking-widest text-[#16a36a]">
      Your saved products
    </p>
    <h2 className="mt-2 text-3xl font-bold">Your watchlist</h2>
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
      {products
        .filter((product) => watchlist.includes(product.name))
        .map((product) => (
          <div
            key={product.name}
            className="rounded-2xl border border-(--border) bg-(--surface) p-5"
          >
            <h3 className="font-semibold">{product.name}</h3>
            <p className="mt-2 text-xl font-bold">{product.price}</p>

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
