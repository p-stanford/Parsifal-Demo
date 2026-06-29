import Router from '@koa/router'
import * as ctrl from '../../controllers/parsifal/cartus'

export const cartusRoutes = new Router()

/**
 * Run a Cartus billing export for a month.
 */
cartusRoutes.post('/api/parsifal/cartus/billing-runs', ctrl.createBillingRun)
/**
 * List the user's previous Cartus billing run directories.
 */
cartusRoutes.get('/api/parsifal/cartus/billing-runs', ctrl.listBillingRuns)
/**
 * Inspect classified Cartus billing rows for a month (no export).
 */
cartusRoutes.post('/api/parsifal/cartus/queries', ctrl.queryBookings)
/**
 * Preview the Cartus fee tally for a month with optional entity exclusions (no export).
 */
cartusRoutes.post('/api/parsifal/cartus/fee-previews', ctrl.previewFees)
