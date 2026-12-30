module.exports = function override(config) {
    config.ignoreWarnings = [
        {
            module: /node_modules\/libheif-js/,
            message: /Critical dependency: require function is used/,
        },
    ];
    return config;
};

// Доступ к локальному турниру с телефона через тот же адрес, что и у страницы.
module.exports.devServer = configure => (proxy, allowedHost) => {
    const config = configure(proxy, allowedHost);
    config.proxy = [
        ...(config.proxy || []),
        { context: ['/api/tennis'], target: 'http://127.0.0.1:8002', changeOrigin: true },
    ];
    return config;
};
