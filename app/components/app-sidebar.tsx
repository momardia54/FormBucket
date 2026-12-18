import { useEffect, useState } from "react"
import { Link, NavLink, useFetcher, useLocation, useParams } from "react-router"
import { useTheme } from "next-themes"
import { Check, ChevronsUpDown, FileText, Globe, KeyRound, LayoutGrid, LogOut, Monitor, Moon, Plus, Settings, ShieldBan, Sun } from "lucide-react"
import type { FormSummary } from "~/server/forms.server"
import { NewFormDialog } from "~/components/new-form-dialog"
import { NewSiteDialog } from "~/components/new-site-dialog"
import { resolveCurrentSite } from "~/lib/current-site"
import type { SiteWithCount } from "~/server/sites.server"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "~/components/ui/sidebar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"

function NavItem({ to, icon: Icon, label, active, muted }: { to: string; icon: React.ComponentType; label: string; active: boolean; muted?: boolean }) {
  const { setOpenMobile } = useSidebar()
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} tooltip={label}>
        <NavLink to={to} prefetch="intent" onClick={() => setOpenMobile(false)}>
          <Icon />
          <span className={muted ? "truncate text-muted-foreground" : "truncate"}>{label}</span>
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

export function AppSidebar({ forms, sites, siteCookie, username }: { forms: FormSummary[]; sites: SiteWithCount[]; siteCookie: string | null; username: string }) {
  const { formId, siteId } = useParams()
  const { pathname } = useLocation()
  const logout = useFetcher()
  const { theme, setTheme } = useTheme()
  const { isMobile, setOpenMobile } = useSidebar()
  const [creating, setCreating] = useState(false)
  const [creatingSite, setCreatingSite] = useState(false)

  // The current website comes from the page when it has one; on API keys and Blocked IPs the last one visited stays.
  const [last, setLast] = useState<string | null>(null)
  const pageSiteId = formId ? forms.find((f) => f.id === formId)?.site_id : siteId
  const pageSite = sites.find((s) => s.id === pageSiteId)?.id ?? null
  useEffect(() => {
    if (pageSite) setLast(pageSite)
  }, [pageSite])
  const site = resolveCurrentSite(sites, forms, { formId, siteId, last, cookie: siteCookie })
  const siteForms = forms.filter((f) => f.site_id === site?.id)
  const base = site ? `/sites/${site.id}` : "/sites"

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent" tooltip="Switch website">
                  <img src="/favicon.svg" alt="" className="size-8 shrink-0 rounded-lg" />
                  <span className="grid flex-1 text-left leading-tight">
                    <span className="truncate font-semibold">{site?.name ?? "FormBucket"}</span>
                    <span className="truncate text-xs text-muted-foreground">{site?.domain || "Website"}</span>
                  </span>
                  <ChevronsUpDown className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="min-w-60" side={isMobile ? "bottom" : "right"} align="start" sideOffset={4}>
                <DropdownMenuLabel className="text-xs text-muted-foreground">Websites</DropdownMenuLabel>
                {sites.map((s) => (
                  <DropdownMenuItem key={s.id} asChild>
                    <Link to={`/sites/${s.id}`} onClick={() => setOpenMobile(false)}>
                      <Globe />
                      <span className="grid min-w-0 flex-1 leading-tight">
                        <span className="truncate">{s.name}</span>
                        {s.domain && <span className="truncate text-xs text-muted-foreground">{s.domain}</span>}
                      </span>
                      {s.id === site?.id && <Check className="ml-auto" />}
                    </Link>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setCreatingSite(true)}>
                  <Plus /> New website
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Forms</SidebarGroupLabel>
          <SidebarGroupAction title="New form" onClick={() => setCreating(true)}>
            <Plus />
            <span className="sr-only">New form</span>
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem to={base} icon={LayoutGrid} label="All forms" active={pathname === base} />
              {siteForms.map((f) => (
                <NavItem key={f.id} to={`/forms/${f.id}/submissions`} icon={FileText} label={f.name} active={f.id === formId} muted={!f.enabled} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Website</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem to={`${base}/settings`} icon={Settings} label="Website settings" active={pathname === `${base}/settings`} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem to="/keys" icon={KeyRound} label="API keys" active={pathname === "/keys"} />
              <NavItem to="/blocked-ips" icon={ShieldBan} label="Blocked IPs" active={pathname === "/blocked-ips"} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sm font-semibold text-sidebar-primary-foreground">
                    {username.charAt(0).toUpperCase()}
                  </span>
                  <span className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{username}</span>
                    <span className="truncate text-xs text-muted-foreground">Admin</span>
                  </span>
                  <ChevronsUpDown className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="min-w-56" side={isMobile ? "top" : "right"} align="end" sideOffset={4}>
                <DropdownMenuLabel className="text-xs text-muted-foreground">Theme</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
                  <DropdownMenuRadioItem value="light">
                    <Sun /> Light
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark">
                    <Moon /> Dark
                  </DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system">
                    <Monitor /> System
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => logout.submit(null, { method: "post", action: "/logout" })}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
      {site && <NewFormDialog open={creating} onOpenChange={setCreating} siteId={site.id} />}
      <NewSiteDialog open={creatingSite} onOpenChange={setCreatingSite} />
    </Sidebar>
  )
}
