
const API_URL = 'https://worthly-api.onrender.com'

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
  retailer: RetailerCreate,
  adminToken: string
): Promise<ApiRetailer> {
  const response = await fetch(`${API_URL}/api/retailers`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(retailer),
  })

  if (!response.ok) {
    throw new Error('Unable to create retailer')
  }

  return response.json()
}
