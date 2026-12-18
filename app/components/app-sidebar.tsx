import { useState } from "react"
import { NavLink, useFetcher, useLocation, useParams } from "react-router"
import { useTheme } from "next-themes"
import { ChevronsUpDown, FileText, KeyRound, LayoutGrid, LogOut, Mail, Monitor, Moon, Plus, ShieldBan, Sun } from "lucide-react"
import type { FormSummary } from "~/server/forms.server"
import { NewFormDialog } from "~/components/new-form-dialog"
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

export function AppSidebar({ forms, username }: { forms: FormSummary[]; username: string }) {
  const { formId } = useParams()
  const { pathname } = useLocation()
  const logout = useFetcher()
  const { theme, setTheme } = useTheme()
  const { isMobile } = useSidebar()
  const [creating, setCreating] = useState(false)

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild tooltip="All forms">
              <NavLink to="/forms">
                <img src="/favicon.svg" alt="" className="size-8 shrink-0 rounded-lg" />
                <span className="grid flex-1 text-left leading-tight">
                  <span className="truncate font-semibold">FormBucket</span>
                  <span className="truncate text-xs text-muted-foreground">Form backend</span>
                </span>
              </NavLink>
            </SidebarMenuButton>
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
              <NavItem to="/forms" icon={LayoutGrid} label="All forms" active={pathname === "/forms"} />
              {forms.map((f) => (
                <NavItem key={f.id} to={`/forms/${f.id}/submissions`} icon={FileText} label={f.name} active={f.id === formId} muted={!f.enabled} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem to="/keys" icon={KeyRound} label="API keys" active={pathname === "/keys"} />
              <NavItem to="/email" icon={Mail} label="Email" active={pathname === "/email"} />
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
      <NewFormDialog open={creating} onOpenChange={setCreating} />
    </Sidebar>
  )
}
