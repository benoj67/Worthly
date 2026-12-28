import { requestJson } from './client'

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
  return requestJson<ApiRetailer[]>('/api/retailers', {
    fallbackMessage: 'Unable to retrieve retailers',
  })
}

export async function createRetailer(
  retailer: RetailerCreate,
  adminToken: string,
): Promise<ApiRetailer> {
  return requestJson<ApiRetailer>('/api/retailers', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(retailer),
    fallbackMessage: 'Unable to create retailer',
  })
}
