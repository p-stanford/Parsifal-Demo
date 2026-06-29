import Router from '@koa/router'
import multer from '@koa/multer'
import * as ctrl from '../../controllers/parsifal/governance-demo'

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25*1024*1024, files: 1 } })

export const governanceDemoRoutes = new Router()

/**
 * Run the full governance pipeline on sample auditing data and return a visual trace.
 */
governanceDemoRoutes.post('/api/parsifal/governance-demo/analyze', ctrl.analyze)

/**
 * Upload a document, extract its text, and run the governance pipeline.
 */
governanceDemoRoutes.post('/api/parsifal/governance-demo/analyze-upload', upload.single('file'), ctrl.analyzeUpload)

/**
 * List audit entries and verify the hash chain for a demo session.
 */
governanceDemoRoutes.get('/api/parsifal/governance-demo/audit', ctrl.getAudit)

/**
 * Tamper with the first audit row of a session to demonstrate chain breakage.
 */
governanceDemoRoutes.post('/api/parsifal/governance-demo/tamper', ctrl.tamper)

/**
 * Reset a demo session by deleting its audit rows and masking map.
 */
governanceDemoRoutes.post('/api/parsifal/governance-demo/reset', ctrl.reset)

/**
 * Return the status of the optional privacy-filter subprocess detector.
 */
governanceDemoRoutes.get('/api/parsifal/governance-demo/detector', ctrl.getDetector)

/**
 * Simulate an export; blocked when audit read-only mode is enabled.
 */
governanceDemoRoutes.post('/api/parsifal/governance-demo/simulate-export', ctrl.simulateExport)
