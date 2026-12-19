
const API_URL = 'http://127.0.0.1:8001'

export type ApiRetailer = {
  id: number
  name: string
  website: string | null
}

export type RetailerCreate = {
  name: string
  website: string | null
}

export async function getRetailers(): Promise<ApiRetailer[]> {
  const response = await fetch(`${API_URL}/api/retailers`)

  if (!response.ok) {
    throw new Error('Unable to retrieve retailers')
  }

  return response.json()
}

export async function createRetailer(
  retailer: RetailerCreate
): Promise<ApiRetailer> {
  const response = await fetch(`${API_URL}/api/retailers`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(retailer),
  })

  if (!response.ok) {
    throw new Error('Unable to create retailer')
  }

  return response.json()
}
