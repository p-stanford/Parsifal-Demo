import { onUnmounted, ref, watch } from 'vue'
import { fetchPowerBiReports } from '@/api/parsifal/powerbi'

const ACTIVE_POLL_INTERVAL_MS = 5000

/**
 * Tracks whether the given workspace currently has at least one viewable
 * Power BI report (a run that produced a project).
 *
 * Refreshes when the workspace changes, when a run starts or finishes, and on
 * a short interval while a run is active — so the report display can surface
 * on its own as soon as the agent generates one, without a manual toggle.
 */
export function usePowerBiAvailability(
  workspace: () => string | null,
  isRunActive: () => boolean,
) {
  const hasPowerBiReports = ref(false)
  let inFlight = false
  let pollTimer: number | null = null

  async function refresh() {
    if (inFlight) return
    inFlight = true
    try {
      const data = await fetchPowerBiReports(workspace())
      hasPowerBiReports.value = (data.runs || []).some(
        (run) => (run.projects?.length || 0) > 0,
      )
    } catch {
      // Keep the last known value on transient failures.
    } finally {
      inFlight = false
    }
  }

  function stopPolling() {
    if (pollTimer === null) return
    window.clearInterval(pollTimer)
    pollTimer = null
  }

  function syncPolling() {
    stopPolling()
    if (!isRunActive()) return
    pollTimer = window.setInterval(() => {
      void refresh()
    }, ACTIVE_POLL_INTERVAL_MS)
  }

  watch(
    workspace,
    () => {
      void refresh()
    },
    { immediate: true },
  )

  watch(
    isRunActive,
    () => {
      void refresh()
      syncPolling()
    },
    { immediate: true },
  )

  onUnmounted(stopPolling)

  return { hasPowerBiReports }
}
