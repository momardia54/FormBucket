import { Link } from "react-router"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "~/components/ui/breadcrumb"
import { Separator } from "~/components/ui/separator"
import { SidebarTrigger } from "~/components/ui/sidebar"
import { cn } from "~/lib/utils"

export type Crumb = { label: string; to?: string }

/** The bar at the top of every dashboard page: sidebar toggle and breadcrumb. */
export function TopBar({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
      <Breadcrumb className="min-w-0">
        <BreadcrumbList className="flex-nowrap">
          {crumbs.map((crumb, i) => {
            const last = i === crumbs.length - 1
            return (
              <span key={crumb.label + i} className="contents">
                <BreadcrumbItem className={cn("min-w-0", !last && "hidden md:inline-flex")}>
                  {last || !crumb.to ? (
                    <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild>
                      <Link to={crumb.to} className="truncate">
                        {crumb.label}
                      </Link>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
                {!last && <BreadcrumbSeparator className="hidden md:block" />}
              </span>
            )
          })}
        </BreadcrumbList>
      </Breadcrumb>
    </header>
  )
}

/** Title, one-line description and actions of a page or a section of a page. */
export function PageTitle({ title, description, actions, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-x-6 gap-y-3", className)}>
      <div className="min-w-0 space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Content area: the full width of the window, with the same padding as the form header. */
export function Page({ children, className }: { children: React.ReactNode; wide?: boolean; className?: string }) {
  return <div className={cn("flex w-full min-w-0 flex-1 flex-col gap-6 p-4 md:px-6", className)}>{children}</div>
}

/**
 * One block of a settings-style page: title and description on the left, the content on the right,
 * separated from the next block by a line instead of a box.
 */
export function Section({
  title,
  description,
  actions,
  tone,
  children,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  tone?: "danger"
  children?: React.ReactNode
}) {
  return (
    <section className="grid gap-x-12 gap-y-4 border-b py-8 first:pt-2 xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-1.5">
        <h2 className={cn("text-base font-semibold", tone === "danger" && "text-destructive")}>{title}</h2>
        {description && <div className="text-sm leading-relaxed text-muted-foreground">{description}</div>}
        {actions && <div className="flex flex-wrap gap-2 pt-2">{actions}</div>}
      </div>
      <div className="grid min-w-0 content-start gap-5">{children}</div>
    </section>
  )
}
