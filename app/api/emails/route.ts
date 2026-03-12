import { createDb } from "@/lib/db"
import { and, eq, lt, or, sql } from "drizzle-orm"
import { NextResponse } from "next/server"
import { emails } from "@/lib/schema"
import { encodeCursor, decodeCursor } from "@/lib/cursor"
import { getUserId } from "@/lib/apiKey"
import { buildEmailFilterConditions, parseEmailFilters } from "@/lib/email-filters"

export const runtime = "edge"

const PAGE_SIZE = 20

export async function GET(request: Request) {
  const userId = await getUserId()
  if (!userId) {
    return NextResponse.json(
      { error: "未登录" },
      { status: 401 }
    )
  }

  const { searchParams } = new URL(request.url)
  const cursor = searchParams.get('cursor')
  const parsedFilters = parseEmailFilters({
    q: searchParams.get("q"),
    createdFrom: searchParams.get("createdFrom"),
    createdTo: searchParams.get("createdTo"),
  })

  if ("error" in parsedFilters) {
    return NextResponse.json(
      { error: parsedFilters.error },
      { status: 400 }
    )
  }

  const db = createDb()

  try {
    const now = new Date()
    const baseConditions = buildEmailFilterConditions(
      userId,
      parsedFilters.filters,
      now
    )

    const totalResult = await db.select({ count: sql<number>`count(*)` })
      .from(emails)
      .where(and(...baseConditions))
    const totalCount = Number(totalResult[0].count)

    const conditions = [...baseConditions]

    if (cursor) {
      let decodedCursor
      try {
        decodedCursor = decodeCursor(cursor)
      } catch {
        return NextResponse.json(
          { error: "无效的分页游标" },
          { status: 400 }
        )
      }

      const { timestamp, id } = decodedCursor
      const cursorCondition = or(
        lt(emails.createdAt, new Date(timestamp)),
        and(
          eq(emails.createdAt, new Date(timestamp)),
          lt(emails.id, id)
        )
      )

      if (cursorCondition) {
        conditions.push(cursorCondition)
      }
    }

    const results = await db.query.emails.findMany({
      where: and(...conditions),
      orderBy: (emails, { desc }) => [
        desc(emails.createdAt),
        desc(emails.id)
      ],
      limit: PAGE_SIZE + 1
    })
    
    const hasMore = results.length > PAGE_SIZE
    const nextCursor = hasMore 
      ? encodeCursor(
          results[PAGE_SIZE - 1].createdAt.getTime(),
          results[PAGE_SIZE - 1].id
        )
      : null
    const emailList = hasMore ? results.slice(0, PAGE_SIZE) : results

    return NextResponse.json({ 
      emails: emailList,
      nextCursor,
      total: totalCount
    })
  } catch (error) {
    console.error('Failed to fetch user emails:', error)
    return NextResponse.json(
      { error: "Failed to fetch emails" },
      { status: 500 }
    )
  }
} 
