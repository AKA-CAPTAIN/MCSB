'use strict';

// Microsoft (premium) login helper.
// mineflayer auth: 'microsoft' uses prismarine-auth device-code flow:
// it prints a URL and a code, you open the URL in any browser and enter the code.
// Cached tokens are stored under ~/.minecraft/nmp-cache (reused on next launch).

function msaPrinter(logger) {
  return (data) => {
    const url = data.verification_uri || 'https://microsoft.com/link';
    logger.info('==============================================');
    logger.info('Microsoft login required (premium account)');
    logger.info(`Open in your browser: ${url}`);
    logger.info(`Enter this code: ${data.user_code}`);
    logger.info(`Expires in ~${Math.round((data.expires_in || 900) / 60)} minutes`);
    logger.info('==============================================');
  };
}

module.exports = { msaPrinter };
