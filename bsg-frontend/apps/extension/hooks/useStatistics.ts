import { useEffect, useState } from 'react';
import { useRoomStore } from '@/stores/useRoomStore';
import { getServerUrl } from '../lib/config';

interface RoomScoreEntry {
    userAuthID: string;
    score: number;
}

export interface RoundProblem {
    id: number;
    name: string;
    slug: string;
    difficulty: string;
}

export interface SolvedProblemInfo {
    problemId: number;
    timestamp: string;
}

export interface RoundDetails {
    roundId: number;
    status: string;
    roundStartTime: string;
    problems: RoundProblem[];
    /** Map of userAuthID → list of solved problem info */
    solvedProblems: Record<string, SolvedProblemInfo[]>;
}

const POLL_INTERVAL_MS = 15_000;

export function useStatistics() {
    const roomId = useRoomStore((s) => s.roomId);
    const [roomScores, setRoomScores] = useState<Record<string, number>>({}); // userAuthID -> room score (sum of that user's round scores)
    const [roundDetails, setRoundDetails] = useState<RoundDetails | null>(null);

    useEffect(() => {
        if (!roomId) return;

        const fetchStats = () => {
            fetch(`${getServerUrl()}/statistics/${roomId}/all`, { credentials: 'include' })
                .then((res) => {
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    return res.json();
                })
                .then((data: { data: RoomScoreEntry[] | null }) => {
                    const scores: Record<string, number> = {};
                    (data.data ?? []).forEach((entry) => { scores[entry.userAuthID] = entry.score; });
                    setRoomScores(scores);
                })
                .catch((err) => console.error('[useStatistics - room scores]', err));

            // Fetch new round details for problem breakdowns
            fetch(`${getServerUrl()}/rooms/${roomId}/round-details`, { credentials: 'include' })
                .then((res) => {
                    if (res.status === 404) return null;
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    return res.json();
                })
                .then((data) => {
                    if (data) setRoundDetails(data);
                })
                .catch((err) => console.error('[useStatistics - round details]', err));
        };

        fetchStats();
        const interval = setInterval(fetchStats, POLL_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [roomId]);

    return { roomScores, roundDetails };
}
