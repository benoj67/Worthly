import { useQuery } from '@tanstack/react-query'
import { Progress } from './components/ui/progress'
import { getProductDealScore } from './api/dealScore'

type Props = {
  productId: number
}

export default function DealScore({ productId }: Props) {
  const {
    data,
    isLoading: loading,
    error,
  } = useQuery({
    queryKey: ['product-deal-score', productId],
    queryFn: ({ signal }) => getProductDealScore(productId, signal),
    staleTime: 60_000,
  })

  if (loading) {
    return <p className="mt-4 text-sm text-(--muted)">Calculating deal score...</p>
  }

  if (error) {
    return <p className="mt-4 text-sm text-red-500">{error.message}</p>
  }

  if (!data) {
    return (
      <p className="mt-4 text-sm text-(--muted)">
        Not enough price data to calculate a deal score.
      </p>
    )
  }

  const scoreColor =
    data.deal_score >= 80
      ? 'text-emerald-500'
      : data.deal_score >= 60
        ? 'text-yellow-500'
        : 'text-(--muted)'

  const scoreLabel =
    data.deal_score >= 80
      ? 'Excellent deal'
      : data.deal_score >= 60
        ? 'Good deal'
        : data.deal_score >= 40
          ? 'Fair price'
          : 'Poor deal'

  return (
    <div className="mt-4 rounded-xl border border-(--border) bg-(--background) p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold">Worthly Deal Score</p>
          <p className={`mt-1 text-sm font-medium ${scoreColor}`}>{scoreLabel}</p>
        </div>

        <div className={`text-3xl font-bold ${scoreColor}`}>
          {data.deal_score}
          <span className="text-sm text-(--muted)">/100</span>
        </div>
      </div>

      <Progress className="mt-3" value={data.deal_score} aria-label="Worthly deal score" />

      <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
        <div>
          <p className="text-(--muted)">Below average</p>
          <p className="mt-1 font-semibold">{data.discount_from_average_percent.toFixed(1)}%</p>
        </div>

        <div>
          <p className="text-(--muted)">Above lowest recorded</p>
          <p className="mt-1 font-semibold">{data.distance_from_lowest_percent.toFixed(1)}%</p>
        </div>
      </div>
    </div>
  )
}
