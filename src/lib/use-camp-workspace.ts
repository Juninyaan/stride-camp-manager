"use client";

import { useEffect, useState } from "react";
import { useSupabase } from "@/lib/supabase-context";
import { loadCampData, seedData, type CampData } from "@/lib/camp-model";

const emptyData: CampData = {
  camps: [],
  participants: [],
  registrations: [],
  monthlyPayments: [],
  transfers: [],
  sessions: [],
  trainers: [],
  sessionTrainers: [],
  attendance: [],
  vitals: [],
};

export function useCampWorkspace() {
  const { client, session } = useSupabase();
  const [reloadVersion, setReloadVersion] = useState(0);
  const [result, setResult] = useState<{
    client: typeof client;
    userId: string | null;
    data: CampData;
    error: string;
  }>(() => ({
    client: null,
    userId: null,
    data: client ? emptyData : seedData(),
    error: "",
  }));

  useEffect(() => {
    if (!client || !session) return;

    let current = true;
    loadCampData(client)
      .then((result) => {
        if (!current) return;
        setResult({ client, userId: session.user.id, data: result, error: "" });
      })
      .catch((cause: unknown) => {
        if (!current) return;
        setResult({
          client,
          userId: session.user.id,
          data: emptyData,
          error: `Could not load your data: ${cause instanceof Error ? cause.message : "Unknown error"}`,
        });
      });

    return () => {
      current = false;
    };
  }, [client, session, reloadVersion]);

  const authenticated = Boolean(client && session);
  const isCurrentResult = Boolean(client && session && result.client === client && result.userId === session.user.id);
  const loading = authenticated && !isCurrentResult;
  const data = !client ? seedData() : isCurrentResult ? result.data : emptyData;
  const error = isCurrentResult ? result.error : "";

  return {
    data,
    loading,
    error,
    client: authenticated ? client : null,
    reload: () => setReloadVersion((version) => version + 1),
  };
}
