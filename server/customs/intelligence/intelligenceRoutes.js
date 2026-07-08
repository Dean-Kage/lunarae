'use strict';

const router = require('express').Router();

router.use('/health',    require('./healthRoutes'));
router.use('/learning',  require('./learningRoutes'));
router.use('/si',        require('./siRoutes'));
router.use('/tariff',    require('./tariffRoutes'));
router.use('/licences',  require('./licenceRoutes'));
router.use('/cbca',      require('./cbcaRoutes'));
router.use('/knowledge', require('./knowledgeRoutes'));
router.use('/audit',     require('./trainingAuditRoutes'));
router.use('/timeline',  require('./timelineRoutes'));
router.use('/assistant', require('./knowledgeAssistantRoutes'));

module.exports = router;
