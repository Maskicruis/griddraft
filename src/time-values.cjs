'use strict';
// Half-day precision is exact in binary and preserves the 0.5-day source rows.
const validDays=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=100000&&Number.isInteger(value*2);
const parseDays=value=>typeof value==='number'?value:/^\d+(?:\.\d+)?\s*(?:工日|天|d)?$/i.test(String(value).trim())?parseFloat(value):NaN;
module.exports={validDays,parseDays};
