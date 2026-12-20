'use client';

import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { clearDataCache } from '@/lib/dataCache';
import type { User, Session } from '@supabase/supabase-js';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  loading: true,
  signOut: async () => {},
});

/**
 * `startGebruiker`: wie er volgens de cookie is ingelogd, al gelezen door de
 * server (layout.tsx). Dan tekent de eerste HTML meteen de app in plaats van
 * een laadscherm, en is er bij openen één beeld minder. De browser controleert
 * het daarna gewoon zelf (getSession hieronder) en de database bewaakt met RLS
 * wat iemand mag zien.
 */
export function AuthProvider({ children, startGebruiker = null }: { children: ReactNode; startGebruiker?: User | null }) {
  const [user, setUser] = useState<User | null>(startGebruiker);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(!startGebruiker);

  useEffect(function () {
    if (!supabase) { setLoading(false); return; }

    // Get initial session
    supabase.auth.getSession().then(function ({ data: { session: s } }) {
      setSession(s);
      /* Zelfde gebruiker als de server al gaf: hetzelfde object houden, anders
         start OrgContext voor niets opnieuw. */
      setUser(function (vorige) {
        const nieuw = s?.user ?? null;
        return vorige?.id === nieuw?.id ? vorige : nieuw;
      });
      setLoading(false);
    });

    /* Supabase vuurt op de achtergrond herhaaldelijk auth-events af (elke ~2
       seconden een SIGNED_IN, ook als er niets verandert). Werden die één op
       één doorgezet, dan kreeg `user` telkens een nieuw object — en omdat
       OrgContext daarop reageert, ging bij élk event opnieuw de organisatie-
       query de deur uit, waarna de meter weer een maand aan ai_usage-rijen
       ophaalde. Dat hield zichzelf in stand: een eeuwigdurende cyclus van
       twee queries per 2 seconden, op élke pagina.

       We schrijven daarom alleen nieuwe state weg als er echt iets veranderd
       is: een andere gebruiker, of een vers token. Blijft alles gelijk, dan
       geven we exact hetzelfde object terug en slaat React de re-render over
       — daarmee is de lus gebroken. */
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      function (_event, s) {
        setSession(function (vorige) {
          return vorige?.access_token === s?.access_token ? vorige : s;
        });
        setUser(function (vorige) {
          const nieuw = s?.user ?? null;
          return vorige?.id === nieuw?.id ? vorige : nieuw;
        });
        setLoading(false);
      }
    );

    return function () {
      subscription.unsubscribe();
    };
  }, []);

  /* Andere gebruiker (of uitgelogd): het geheugen tussen pagina's hoort bij
     de vorige en mag niet blijven staan. In een effect, niet in de setState-
     updater: die hoort zuiver te zijn. */
  const vorigeIdRef = useRef<string | null | undefined>(undefined);
  useEffect(function () {
    const id = user?.id ?? null;
    if (vorigeIdRef.current !== undefined && vorigeIdRef.current !== id) clearDataCache();
    vorigeIdRef.current = id;
  }, [user]);

  const signOut = useCallback(async function () {
    if (!supabase) return;
    await supabase.auth.signOut();
    clearDataCache();
    setUser(null);
    setSession(null);
    window.location.href = '/login';
  }, []);

  return (
    <AuthContext.Provider value={{ user, session, loading, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
