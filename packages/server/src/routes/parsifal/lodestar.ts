import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/lodestar'

export const lodestarRoutes = new Router()

/**
 * Run a Lodestar shipment scrub on a report workbook inside the user's workspace.
 */
lodestarRoutes.post('/api/parsifal/lodestar/scrub-runs', ctrl.createScrubRun)
/**
 * List the user's previous Lodestar scrub run directories.
 */
lodestarRoutes.get('/api/parsifal/lodestar/scrub-runs', ctrl.listScrubRuns)
/**
 * Analyze a Lodestar report and return flagged rows without writing files.
 */
lodestarRoutes.post('/api/parsifal/lodestar/analyses', ctrl.analyzeReport)
