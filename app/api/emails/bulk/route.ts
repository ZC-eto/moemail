import { NextResponse } from "next/server"
import { and, inArray } from "drizzle-orm"
import { createDb } from "@/lib/db"
import { getUserId } from "@/lib/apiKey"
import { emails, messages } from "@/lib/schema"
import { buildEmailFilterConditions, hasEmailFilters, parseEmailFilters } from "@/lib/email-filters"

export const runtime = "edge"

const DELETE_BATCH_SIZE = 200

export async function POST(request: Request) {
  const userId = await getUserId()
  if (!userId) {
    return NextResponse.json(
      { error: "未登录" },
      { status: 401 }
    )
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: "请求体格式错误" },
      { status: 400 }
    )
  }

  if (body.confirm !== true) {
    return NextResponse.json(
      { error: "批量删除需要二次确认" },
      { status: 400 }
    )
  }

  const parsedFilters = parseEmailFilters({
    q: typeof body.q === "string" ? body.q : null,
    createdFrom: typeof body.createdFrom === "string" ? body.createdFrom : null,
    createdTo: typeof body.createdTo === "string" ? body.createdTo : null,
  })

  if ("error" in parsedFilters) {
    return NextResponse.json(
      { error: parsedFilters.error },
      { status: 400 }
    )
  }

  if (!hasEmailFilters(parsedFilters.filters)) {
    return NextResponse.json(
      { error: "请先设置筛选条件后再批量删除" },
      { status: 400 }
    )
  }

  const db = createDb()

  try {
    const conditions = buildEmailFilterConditions(
      userId,
      parsedFilters.filters,
      new Date()
    )

    const matchedEmails = await db
      .select({ id: emails.id })
      .from(emails)
      .where(and(...conditions))

    const targetIds = matchedEmails.map((email) => email.id)
    if (targetIds.length === 0) {
      return NextResponse.json({
        success: true,
        deletedCount: 0,
      })
    }

    for (let index = 0; index < targetIds.length; index += DELETE_BATCH_SIZE) {
      const batchIds = targetIds.slice(index, index + DELETE_BATCH_SIZE)

      await db
        .delete(messages)
        .where(inArray(messages.emailId, batchIds))

      await db
        .delete(emails)
        .where(inArray(emails.id, batchIds))
    }

    return NextResponse.json({
      success: true,
      deletedCount: targetIds.length,
    })
  } catch (error) {
    console.error("Failed to bulk delete emails:", error)
    return NextResponse.json(
      { error: "批量删除邮箱失败" },
      { status: 500 }
    )
  }
}
