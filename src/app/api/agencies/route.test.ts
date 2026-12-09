/* @vitest-environment node */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildAgency } from '@/test/factories'

const { getAgencies, getCommonwealthAgencies } = vi.hoisted(() => ({
  getAgencies: vi.fn(),
  getCommonwealthAgencies: vi.fn(),
}))

vi.mock('@/lib/data-service', () => ({
  getAgencies,
  getCommonwealthAgencies,
}))

import { GET } from './route'

describe('/api/agencies', () => {
  beforeEach(() => {
    getAgencies.mockReset()
    getCommonwealthAgencies.mockReset()
  })

  it('returns commonwealth agencies when requested explicitly', async () => {
    const agencies = [buildAgency({ id: 'commonwealth-agency' })]
    getCommonwealthAgencies.mockResolvedValue(agencies)

    const response = await GET(new Request('https://example.com/api/agencies?commonwealth=true'))

    expect(getCommonwealthAgencies).toHaveBeenCalledTimes(1)
    expect(getAgencies).not.toHaveBeenCalled()
    await expect(response.json()).resolves.toEqual({
      data: agencies,
      total: 1,
      success: true,
    })
  })

  it('rejects commonwealth=true combined with a jurisdiction filter', async () => {
    const response = await GET(
      new Request('https://example.com/api/agencies?commonwealth=true&jurisdiction=federal'),
    )

    expect(response.status).toBe(400)
    expect(getCommonwealthAgencies).not.toHaveBeenCalled()
    expect(getAgencies).not.toHaveBeenCalled()
    await expect(response.json()).resolves.toEqual({
      error: 'commonwealth=true cannot be combined with level or jurisdiction.',
      success: false,
    })
  })

  it('rejects commonwealth=true combined with a level filter', async () => {
    const response = await GET(
      new Request('https://example.com/api/agencies?commonwealth=true&level=state'),
    )

    expect(response.status).toBe(400)
    expect(getCommonwealthAgencies).not.toHaveBeenCalled()
    expect(getAgencies).not.toHaveBeenCalled()
  })

  it('forwards level and jurisdiction filters to the data service', async () => {
    const agencies = [buildAgency({ id: 'federal-agency' })]
    getAgencies.mockResolvedValue(agencies)

    const response = await GET(
      new Request('https://example.com/api/agencies?level=federal&jurisdiction=federal'),
    )

    expect(getAgencies).toHaveBeenCalledWith({
      level: 'federal',
      jurisdiction: 'federal',
    })
    await expect(response.json()).resolves.toEqual({
      data: agencies,
      total: 1,
      success: true,
    })
  })

  it('rejects an invalid level filter', async () => {
    const response = await GET(
      new Request('https://example.com/api/agencies?level=council'),
    )

    expect(response.status).toBe(400)
    expect(getAgencies).not.toHaveBeenCalled()
    expect(getCommonwealthAgencies).not.toHaveBeenCalled()
    await expect(response.json()).resolves.toEqual({
      error: 'Invalid level. Allowed values: federal, state',
      success: false,
    })
  })

  it('rejects an invalid commonwealth filter', async () => {
    const response = await GET(
      new Request('https://example.com/api/agencies?commonwealth=yes'),
    )

    expect(response.status).toBe(400)
    expect(getAgencies).not.toHaveBeenCalled()
    expect(getCommonwealthAgencies).not.toHaveBeenCalled()
    await expect(response.json()).resolves.toEqual({
      error: 'Invalid commonwealth. Allowed values: true, false',
      success: false,
    })
  })

  it('treats empty level and commonwealth params as absent', async () => {
    getAgencies.mockResolvedValue([])

    const response = await GET(
      new Request('https://example.com/api/agencies?level=&commonwealth='),
    )

    expect(getCommonwealthAgencies).not.toHaveBeenCalled()
    expect(getAgencies).toHaveBeenCalledWith({
      level: undefined,
      jurisdiction: undefined,
    })
    expect(response.status).toBe(200)
  })

  it('does not take the commonwealth shortcut when commonwealth=false', async () => {
    getAgencies.mockResolvedValue([])

    const response = await GET(
      new Request('https://example.com/api/agencies?commonwealth=false'),
    )

    expect(getCommonwealthAgencies).not.toHaveBeenCalled()
    expect(getAgencies).toHaveBeenCalledWith({
      level: undefined,
      jurisdiction: undefined,
    })
    expect(response.status).toBe(200)
  })
})
