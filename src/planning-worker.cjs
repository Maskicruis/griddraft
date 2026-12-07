'use strict';
const {parentPort,workerData}=require('node:worker_threads');
try{parentPort.postMessage({result:require('./planner.cjs').comparePlans(workerData.graph,workerData.config)});}
catch(error){parentPort.postMessage({error:error.message,code:error.code});}
