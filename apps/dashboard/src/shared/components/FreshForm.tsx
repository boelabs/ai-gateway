"use client";

import { useRouter } from "next/navigation";

import {
	useLayoutEffect,
	type ReactNode,
	createContext,
	useCallback,
	useContext,
	useState,
	Fragment,
	useRef,
} from "react";

const DoneContext = createContext<() => void>(() => {
	// Outside a FreshForm nothing is kept, so there is nothing to drop.
});

/**
 * Tells the page's `FreshForm` that what the form held was saved. Call it once the save succeeded:
 * the form starts over as soon as its page is left.
 */
export function useFormDone(): () => void {
	return useContext(DoneContext);
}

/**
 * A form that opens as its page describes it, on every visit. With Cache Components, Next hides the
 * pages it leaves (React's Activity) instead of unmounting them, so a form would come back with
 * everything typed last time, secrets included. A link to the page always starts over; the browser's
 * back button returns to a draft, unless it was already saved.
 */
export function FreshForm({ children }: { children: ReactNode }) {
	const { bfcacheId } = useRouter();
	const [round, setRound] = useState(0);
	const saved = useRef(false);
	const done = useCallback(() => {
		saved.current = true;
	}, []);
	useLayoutEffect(
		// Runs when the page is hidden, before anyone can come back to it.
		() => () => {
			if (saved.current) {
				saved.current = false;
				setRound((current) => current + 1);
			}
		},
		[],
	);
	return (
		<DoneContext.Provider value={done}>
			<Fragment key={`${bfcacheId}:${round}`}>{children}</Fragment>
		</DoneContext.Provider>
	);
}
