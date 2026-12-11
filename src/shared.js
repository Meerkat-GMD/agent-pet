'use strict';
// Shared between the Electron app and the hook script.
module.exports = {
  HOST: '127.0.0.1',
  PORT: Number(process.env.AGENT_PET_PORT) || 47321,
  // Custom header: browsers can't send it cross-origin without a CORS preflight,
  // so random web pages can't spam the pet.
  HEADER: 'x-agent-pet',
};
