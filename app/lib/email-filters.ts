import { eq, gt, gte, lte, sql, type SQL } from "drizzle-orm"
import { emails } from "./schema"

export interface EmailFilters {
  query: string
  createdFrom: Date | null
  createdTo: Date | null
}

interface EmailFilterInput {
  q?: string | null
  createdFrom?: string | null
  createdTo?: string | null
}

const parseDateValue = (value?: string | null) => {
  if (!value) {
    return null
  }

  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }

  return parsed
}

const escapeLikePattern = (value: string) => value.replace(/[\\%_]/g, "\\$&")

export const hasEmailFilters = (filters: EmailFilters) =>
  Boolean(filters.query || filters.createdFrom || filters.createdTo)

export const parseEmailFilters = (input: EmailFilterInput) => {
  const query = input.q?.trim() ?? ""
  const createdFrom = parseDateValue(input.createdFrom)
  const createdTo = parseDateValue(input.createdTo)

  if (input.createdFrom && !createdFrom) {
    return { error: "无效的开始时间" } as const
  }

  if (input.createdTo && !createdTo) {
    return { error: "无效的结束时间" } as const
  }

  if (createdFrom && createdTo && createdFrom > createdTo) {
    return { error: "开始时间不能晚于结束时间" } as const
  }

  return {
    filters: {
      query,
      createdFrom,
      createdTo,
    },
  } as const
}

export const buildEmailFilterConditions = (
  userId: string,
  filters: EmailFilters,
  now: Date
) => {
  const conditions: SQL[] = [
    eq(emails.userId, userId),
    gt(emails.expiresAt, now),
  ]

  if (filters.query) {
    const pattern = `%${escapeLikePattern(filters.query.toLowerCase())}%`
    conditions.push(
      sql`LOWER(${emails.address}) LIKE ${pattern}`
    )
  }

  if (filters.createdFrom) {
    conditions.push(gte(emails.createdAt, filters.createdFrom))
  }

  if (filters.createdTo) {
    conditions.push(lte(emails.createdAt, filters.createdTo))
  }

  return conditions
}
