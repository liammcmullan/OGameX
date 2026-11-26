module.exports = {
  apps: [
    {
      name: 'ogamex-server',
      cwd: '/home/liam/game/OGameX/modern/apps/server',
      script: 'npm',
      args: 'run start',
      env: {
        NODE_ENV: 'production',
        PORT: '3004',
        HOST: '0.0.0.0',
      },
    },
    {
      name: 'ogamex',
      cwd: '/home/liam/game/OGameX/modern/apps/client',
      script: 'npm',
      args: 'run preview',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
