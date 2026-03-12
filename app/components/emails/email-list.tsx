"use client"

import { useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import { useTranslations } from "next-intl"
import { CreateDialog } from "./create-dialog"
import { ShareDialog } from "./share-dialog"
import { Mail, RefreshCw, Search, Trash2, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useThrottle } from "@/hooks/use-throttle"
import { EMAIL_CONFIG } from "@/config"
import { useToast } from "@/components/ui/use-toast"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { ROLES } from "@/lib/permissions"
import { useUserRole } from "@/hooks/use-user-role"
import { useConfig } from "@/hooks/use-config"

interface Email {
  id: string
  address: string
  createdAt: number
  expiresAt: number
}

interface EmailListProps {
  onEmailSelect: (email: Email | null) => void
  selectedEmailId?: string
}

interface EmailResponse {
  emails: Email[]
  nextCursor: string | null
  total: number
}

interface BulkDeleteResponse {
  success: boolean
  deletedCount: number
}

const SEARCH_DEBOUNCE_MS = 300

const toIsoDateTime = (value: string) => {
  if (!value) {
    return null
  }

  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }

  return parsed.toISOString()
}

export function EmailList({ onEmailSelect, selectedEmailId }: EmailListProps) {
  const { data: session } = useSession()
  const { config } = useConfig()
  const { role } = useUserRole()
  const t = useTranslations("emails.list")
  const tCommon = useTranslations("common.actions")
  const [emails, setEmails] = useState<Email[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [total, setTotal] = useState(0)
  const [emailToDelete, setEmailToDelete] = useState<Email | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [query, setQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  const [createdFrom, setCreatedFrom] = useState("")
  const [createdTo, setCreatedTo] = useState("")
  const requestIdRef = useRef(0)
  const { toast } = useToast()

  const hasPendingQuery = query.trim() !== debouncedQuery
  const hasAppliedFilters = Boolean(debouncedQuery || createdFrom || createdTo)
  const hasAnyFilters = Boolean(query.trim() || debouncedQuery || createdFrom || createdTo)

  const getAppliedFilters = () => ({
    q: debouncedQuery,
    createdFrom,
    createdTo,
  })

  const getSubmitFilters = () => ({
    q: query.trim(),
    createdFrom,
    createdTo,
  })

  const buildUrl = (cursor?: string, filters = getAppliedFilters()) => {
    const url = new URL("/api/emails", window.location.origin)
    if (cursor) {
      url.searchParams.set("cursor", cursor)
    }

    if (filters.q) {
      url.searchParams.set("q", filters.q)
    }

    const createdFromValue = toIsoDateTime(filters.createdFrom)
    if (createdFromValue) {
      url.searchParams.set("createdFrom", createdFromValue)
    }

    const createdToValue = toIsoDateTime(filters.createdTo)
    if (createdToValue) {
      url.searchParams.set("createdTo", createdToValue)
    }

    return url
  }

  const fetchEmails = async (
    options: {
      cursor?: string
      append?: boolean
      refresh?: boolean
      filters?: ReturnType<typeof getAppliedFilters>
    } = {}
  ) => {
    const { cursor, append = false, refresh = false, filters = getAppliedFilters() } = options
    const requestId = ++requestIdRef.current

    try {
      const response = await fetch(buildUrl(cursor, filters))
      const data = await response.json() as EmailResponse | { error: string }

      if (!response.ok) {
        throw new Error((data as { error: string }).error || t("fetchFailed"))
      }

      if (requestId !== requestIdRef.current) {
        return
      }

      const emailResponse = data as EmailResponse
      setNextCursor(emailResponse.nextCursor)
      setTotal(emailResponse.total)

      if (append) {
        setEmails(prev => [...prev, ...emailResponse.emails])
        return
      }

      setEmails(emailResponse.emails)
      if (
        selectedEmailId &&
        !emailResponse.emails.some((email) => email.id === selectedEmailId)
      ) {
        onEmailSelect(null)
      }
    } catch (error) {
      if (requestId !== requestIdRef.current) {
        return
      }

      console.error("Failed to fetch emails:", error)
      toast({
        title: t("error"),
        description: error instanceof Error ? error.message : t("fetchFailed"),
        variant: "destructive"
      })
    } finally {
      if (requestId !== requestIdRef.current) {
        return
      }

      setLoading(false)
      setRefreshing(false)
      setLoadingMore(false)

      if (refresh) {
        setBulkDeleteOpen(false)
      }
    }
  }

  const handleRefresh = async () => {
    setRefreshing(true)
    await fetchEmails({ refresh: true })
  }

  const handleScroll = useThrottle((e: React.UIEvent<HTMLDivElement>) => {
    if (loadingMore || !nextCursor) return

    const { scrollHeight, scrollTop, clientHeight } = e.currentTarget
    const threshold = clientHeight * 1.5
    const remainingScroll = scrollHeight - scrollTop

    if (remainingScroll <= threshold) {
      setLoadingMore(true)
      fetchEmails({
        cursor: nextCursor,
        append: true,
      })
    }
  }, 200)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim())
    }, SEARCH_DEBOUNCE_MS)

    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (!session) return

    setLoading(true)
    setNextCursor(null)
    fetchEmails({
      filters: getAppliedFilters(),
    })
  }, [session, debouncedQuery, createdFrom, createdTo])

  const handleDelete = async (email: Email) => {
    try {
      const response = await fetch(`/api/emails/${email.id}`, {
        method: "DELETE"
      })

      if (!response.ok) {
        const data = await response.json()
        toast({
          title: t("error"),
          description: (data as { error: string }).error,
          variant: "destructive"
        })
        return
      }

      setEmails(prev => prev.filter(e => e.id !== email.id))
      setTotal(prev => Math.max(0, prev - 1))

      toast({
        title: t("success"),
        description: t("deleteSuccess")
      })

      if (selectedEmailId === email.id) {
        onEmailSelect(null)
      }
    } catch {
      toast({
        title: t("error"),
        description: t("deleteFailed"),
        variant: "destructive"
      })
    } finally {
      setEmailToDelete(null)
    }
  }

  const clearFilters = () => {
    setQuery("")
    setDebouncedQuery("")
    setCreatedFrom("")
    setCreatedTo("")
  }

  const handleBulkDelete = async () => {
    const filters = getSubmitFilters()
    const payload = {
      q: filters.q || undefined,
      createdFrom: toIsoDateTime(filters.createdFrom) || undefined,
      createdTo: toIsoDateTime(filters.createdTo) || undefined,
      confirm: true,
    }

    try {
      setBulkDeleting(true)

      const response = await fetch("/api/emails/bulk", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      })

      const data = await response.json() as BulkDeleteResponse | { error: string }
      if (!response.ok) {
        throw new Error((data as { error: string }).error || t("bulkDeleteFailed"))
      }

      toast({
        title: t("success"),
        description: t("bulkDeleteSuccess", {
          count: (data as BulkDeleteResponse).deletedCount
        })
      })

      onEmailSelect(null)
      setLoading(true)
      await fetchEmails({
        refresh: true,
        filters: getAppliedFilters(),
      })
    } catch (error) {
      toast({
        title: t("error"),
        description: error instanceof Error ? error.message : t("bulkDeleteFailed"),
        variant: "destructive"
      })
    } finally {
      setBulkDeleting(false)
      setBulkDeleteOpen(false)
    }
  }

  const listCountLabel = role === ROLES.EMPEROR
    ? t("emailCountUnlimited", { count: total })
    : t("emailCount", {
        count: total,
        max: config?.maxEmails || EMAIL_CONFIG.MAX_ACTIVE_EMAILS
      })

  const bulkDeleteDisabled = !hasAppliedFilters || hasPendingQuery || total === 0 || bulkDeleting

  if (!session) return null

  return (
    <>
      <div className="flex flex-col h-full">
        <div className="p-2 border-b border-primary/20 space-y-2">
          <div className="flex justify-between items-center gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Button
                variant="ghost"
                size="icon"
                onClick={handleRefresh}
                disabled={refreshing}
                className={cn("h-8 w-8 shrink-0", refreshing && "animate-spin")}
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
              <span className="text-xs text-gray-500 truncate">
                {hasAppliedFilters ? t("filteredCount", { count: total }) : listCountLabel}
              </span>
            </div>
            <CreateDialog onEmailCreated={handleRefresh} />
          </div>

          <div className="grid gap-2">
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-wide text-gray-500">
                {t("searchLabel")}
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("searchPlaceholder")}
                  className="pl-9"
                />
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <div className="text-[11px] uppercase tracking-wide text-gray-500">
                  {t("createdFrom")}
                </div>
                <Input
                  type="datetime-local"
                  value={createdFrom}
                  onChange={(e) => setCreatedFrom(e.target.value)}
                  aria-label={t("createdFrom")}
                />
              </div>

              <div className="space-y-1">
                <div className="text-[11px] uppercase tracking-wide text-gray-500">
                  {t("createdTo")}
                </div>
                <Input
                  type="datetime-local"
                  value={createdTo}
                  onChange={(e) => setCreatedTo(e.target.value)}
                  aria-label={t("createdTo")}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-gray-500">
                {hasPendingQuery ? t("updatingFilters") : t("filtersRequired")}
              </span>
              <div className="ml-auto flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={clearFilters}
                  disabled={!hasAnyFilters && !hasPendingQuery}
                >
                  <X className="h-3.5 w-3.5" />
                  {t("clearFilters")}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setBulkDeleteOpen(true)}
                  disabled={bulkDeleteDisabled}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {bulkDeleting ? t("bulkDeleting") : t("bulkDelete")}
                </Button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-2" onScroll={handleScroll}>
          {loading ? (
            <div className="text-center text-sm text-gray-500">{t("loading")}</div>
          ) : emails.length > 0 ? (
            <div className="space-y-1">
              {emails.map(email => (
                <div
                  key={email.id}
                  className={cn("flex items-center gap-2 p-2 rounded cursor-pointer text-sm group",
                    "hover:bg-primary/5",
                    selectedEmailId === email.id && "bg-primary/10"
                  )}
                  onClick={() => onEmailSelect(email)}
                >
                  <Mail className="h-4 w-4 text-primary/60 shrink-0" />
                  <div className="truncate flex-1 min-w-0">
                    <div className="font-medium truncate">{email.address}</div>
                    <div className="text-xs text-gray-500 truncate">
                      {new Date(email.expiresAt).getFullYear() === 9999 ? (
                        t("permanent")
                      ) : (
                        `${t("expiresAt")}: ${new Date(email.expiresAt).toLocaleString()}`
                      )}
                    </div>
                  </div>
                  <div className="opacity-0 group-hover:opacity-100 flex gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <ShareDialog emailId={email.id} emailAddress={email.address} />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEmailToDelete(email)
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
              {loadingMore && (
                <div className="text-center text-sm text-gray-500 py-2">
                  {t("loadingMore")}
                </div>
              )}
            </div>
          ) : (
            <div className="text-center text-sm text-gray-500 space-y-1">
              <div>{t("noEmails")}</div>
              {hasAppliedFilters && (
                <div className="text-xs text-gray-500">{t("emptyFilteredHint")}</div>
              )}
            </div>
          )}
        </div>
      </div>

      <AlertDialog open={!!emailToDelete} onOpenChange={() => setEmailToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteConfirm")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteDescription", { email: emailToDelete?.address || "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              onClick={() => emailToDelete && handleDelete(emailToDelete)}
            >
              {tCommon("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("bulkDelete")}</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <p>{t("bulkDeleteDescription", { count: total })}</p>
              {query.trim() && (
                <p>{t("searchLabel")}: {query.trim()}</p>
              )}
              {createdFrom && (
                <p>{t("createdFrom")}: {new Date(createdFrom).toLocaleString()}</p>
              )}
              {createdTo && (
                <p>{t("createdTo")}: {new Date(createdTo).toLocaleString()}</p>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkDeleting}>
              {tCommon("cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              onClick={handleBulkDelete}
              disabled={bulkDeleting}
            >
              {bulkDeleting ? t("bulkDeleting") : tCommon("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
