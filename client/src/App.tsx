import React, { useState, useEffect, useRef } from "react";
import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { coalesce, isApiChanged } from "./lib/liveRefresh";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { setKeybindOverrides } from "@/lib/keybinds";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";
import NotFound from "@/pages/not-found";
import Home from "@/pages/Home";
import Campaign from "@/pages/Campaign";
import MyCampaigns from "@/pages/MyCampaigns";
import Login from "@/pages/Login";
import SignUp from "@/pages/SignUp";
import ForgotPassword from "@/pages/ForgotPassword";
import ResetPassword from "@/pages/ResetPassword";
import AdminSettings from "@/pages/AdminSettings";
import Maps from "@/pages/Maps";
import MapEditor from "@/pages/MapEditor";

// The older systems' personal library (v3 items, spells, species, classes):
// the Admin Settings page, always in personal mode.
//
// Agnostic no longer has one. A GM brings sheets straight into their campaign
// from the admin library or from another campaign of their own, which is what
// a personal library was a long way round to — so this page's Agnostic tab
// points them at that instead.
function MyLibraryPage() {
  return <AdminSettings forcePersonal />;
}
import SiteSecurity from "@/pages/SiteSecurity";
import Notes from "@/pages/Notes";
import Join from "@/pages/Join";
import CanvasRealmsApp from "@/pages/CanvasRealmsApp";
import SharedWorldView from "@/pages/SharedWorldView";
import Spectate from "@/pages/Spectate";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import { BannedScreen } from "@/components/BannedScreen";

/** Loads the signed-in user's keyboard shortcuts (same in every campaign). */
function KeybindsLoader() {
  const { user } = useAuth();
  const { data } = useQuery<{ keybinds: Record<string, string[]> }>({
    queryKey: ['/api/me/keybinds'],
    queryFn: async () => {
      const res = await fetch('/api/me/keybinds', { credentials: 'include' });
      if (!res.ok) return { keybinds: {} };
      return res.json();
    },
    enabled: !!user,
    staleTime: Infinity,
  });
  useEffect(() => { setKeybindOverrides(user ? data?.keybinds ?? {} : {}); }, [user, data]);
  return null;
}

/**
 * One sweeper for the whole app, so changes landing together cost one refetch
 * rather than one each. Queries that aren't on screen are only marked stale;
 * the ones that are get asked again.
 */
const sweepStale = coalesce(() => queryClient.invalidateQueries());

function SiteUpdateBanner() {
  const { user } = useAuth();
  const [showBanner, setShowBanner] = useState(false);
  const [message, setMessage] = useState("");
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!user) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    const connect = () => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      
      wsRef.current = new WebSocket(wsUrl);

      wsRef.current.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'keybinds_updated') {
            // Shortcuts changed on another tab/device - use them here too.
            setKeybindOverrides(data.keybinds);
            queryClient.setQueryData(['/api/me/keybinds'], { keybinds: data.keybinds });
          }
          if (isApiChanged(data)) {
            // A route changed something and sent nothing precise about it.
            // Drop the cached answers and ask again for whatever is on
            // screen, so this tab is right without anybody reloading it.
            // See client/src/lib/liveRefresh.ts.
            sweepStale();
          }
          if (data.type === 'site_update') {
            setMessage(data.message || "App updated, please refresh to continue using. Failure to do so may cause issues with syncing or other.");
            setShowBanner(true);
          }
          if (data.type === 'admin_data_changed') {
            const entityQueryMap: Record<string, string[][]> = {
              'system-items': [['system-items-summary'], ['system-items'], ['admin-archived-items'], ['item-image']],
              'classes': [['admin-classes'], ['classes']],
              'system-spells': [['system-spells'], ['system-spells-summary'], ['admin-archived-spells']],
              'system-species': [['system-species'], ['species']],
              'feat-templates': [['feat-templates']],
              'feat-trees': [['feat-trees']],
              'feats': [['feat-trees']],
              'feat-connections': [['feat-trees']],
              'skills': [['system-skills']],
              'character-templates': [['character-templates'], ['admin-character-templates']],
              'character-template-folders': [['character-template-folders']],
              'system-traits': [['system-traits'], ['public-traits']],
              'token-effects': [['token-effects']],
              'spell-effects': [['system-spells'], ['token-effects']],
              'item-effects': [['system-items'], ['system-items-summary'], ['token-effects']],
              'item-templates': [['item-templates'], ['system-items'], ['system-items-summary'], ['item-image']],
              'crafter-recipe-templates': [['crafter-recipe-templates'], ['crafter-recipe-template'], ['crafter-template-links'], ['craft-recipes-play']],
              'craft-recipes': [['craft-recipes'], ['craft-recipes-template'], ['crafter-recipe-template'], ['craft-recipes-play']],
            };
            const keys = entityQueryMap[data.entity];
            if (keys) {
              keys.forEach(key => queryClient.invalidateQueries({ queryKey: key }));
            }
          }
        } catch (e) {
          console.error('Error parsing WebSocket message:', e);
        }
      };

      wsRef.current.onclose = () => {
        if (reconnectTimeoutRef.current) {
          clearTimeout(reconnectTimeoutRef.current);
        }
        reconnectTimeoutRef.current = setTimeout(connect, 5000);
      };

      wsRef.current.onerror = (error) => {
        console.error('SiteUpdateBanner WebSocket error:', error);
      };
    };

    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [user]);

  if (!showBanner) return null;

  return (
    <div 
      className="fixed top-0 left-0 right-0 z-[9999] bg-amber-500 text-stone-900 px-4 pb-3 pt-[calc(0.75rem+var(--sa-t))] shadow-lg"
      data-testid="site-update-banner"
    >
      <div className="container mx-auto flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2 font-medium">
          <RefreshCw className="h-5 w-5 animate-spin" />
          <span>{message}</span>
        </div>
        <Button
          onClick={() => window.location.reload()}
          className="bg-stone-900 text-amber-400 hover:bg-stone-800 font-semibold"
          data-testid="button-refresh-now"
        >
          Refresh Now
        </Button>
      </div>
    </div>
  );
}

// Protected Route Component
function ProtectedRoute({ component: Component }: { component: React.ComponentType<any> }) {
  const [location, setLocation] = useLocation();
  const { user, loading } = useAuth();
  const [hasRedirected, setHasRedirected] = React.useState(false);

  React.useEffect(() => {
    if (!loading && !user && !hasRedirected) {
      setHasRedirected(true);
      setLocation("/login");
    }
  }, [loading, user, hasRedirected, setLocation]);

  if (loading) return null;
  if (!user) return null;

  return <Component />;
}

function RedirectTo({ path }: { path: string }) {
  const [, setLocation] = useLocation();
  React.useEffect(() => {
    setLocation(path, { replace: true });
  }, [path, setLocation]);
  return null;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      <Route path="/signup" component={SignUp} />
      <Route path="/forgot-password" component={ForgotPassword} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/">
        {() => <ProtectedRoute component={Home} />}
      </Route>
      <Route path="/campaign/:id">
        {() => <ProtectedRoute component={Campaign} />}
      </Route>
      <Route path="/campaign">
        {() => <ProtectedRoute component={Campaign} />}
      </Route>
      <Route path="/my-campaigns">
        {() => <ProtectedRoute component={MyCampaigns} />}
      </Route>
      <Route path="/admin">
        {() => <ProtectedRoute component={AdminSettings} />}
      </Route>
      <Route path="/library">
        {() => <ProtectedRoute component={MyLibraryPage} />}
      </Route>
      <Route path="/admin/security">
        {() => <ProtectedRoute component={SiteSecurity} />}
      </Route>
      <Route path="/notes">
        {() => <ProtectedRoute component={Notes} />}
      </Route>
      <Route path="/maps">
        {() => <ProtectedRoute component={Maps} />}
      </Route>
      <Route path="/maps/:id">
        {() => <ProtectedRoute component={MapEditor} />}
      </Route>
      <Route path="/notes/:id">
        {() => <ProtectedRoute component={Notes} />}
      </Route>
      <Route path="/join/:code">
        {() => <ProtectedRoute component={Join} />}
      </Route>
      <Route path="/worldbuilder">
        {() => <RedirectTo path="/app" />}
      </Route>
      <Route path="/app/realm/:realmId/node/:nodeId">
        {() => <ProtectedRoute component={CanvasRealmsApp} />}
      </Route>
      <Route path="/app/realm/:realmId">
        {() => <ProtectedRoute component={CanvasRealmsApp} />}
      </Route>
      <Route path="/app">
        {() => <ProtectedRoute component={CanvasRealmsApp} />}
      </Route>
      <Route path="/spectate/:token" component={Spectate} />
      <Route path="/world/:token" component={SharedWorldView} />
      <Route path="/shared/:token" component={SharedWorldView} />
      <Route component={NotFound} />
    </Switch>
  );
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-black text-white flex items-center justify-center p-8">
          <div className="max-w-lg text-center space-y-4">
            <h1 className="text-2xl font-bold text-red-400">Something went wrong</h1>
            <p className="text-stone-400">{this.state.error?.message}</p>
            <pre className="text-xs text-stone-500 text-left overflow-auto max-h-40 bg-stone-900 p-3 rounded">
              {this.state.error?.stack}
            </pre>
            <Button
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.reload();
              }}
              className="bg-amber-600 hover:bg-amber-700"
            >
              Reload Page
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppContent() {
  const { isBanned, banDetails } = useAuth();

  if (isBanned) {
    return <BannedScreen banExpiresAt={banDetails?.banExpiresAt} />;
  }

  return (
    <>
      <SiteUpdateBanner />
      <KeybindsLoader />
      <Toaster />
      <ErrorBoundary>
        <Router />
      </ErrorBoundary>
    </>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <AppContent />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
