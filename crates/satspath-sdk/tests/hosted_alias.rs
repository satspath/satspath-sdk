use satspath_sdk::hosted_alias::{discover_with, MainnetRecord};

#[tokio::test]
async fn mainnet_record_queries_follow_daemon_scope() {
    for (rail, expected) in [
        (
            MainnetRecord::Ark,
            vec!["u@satspath.com", "u@ark.satspath.com"],
        ),
        (
            MainnetRecord::LightningProfile,
            vec!["u@satspath.com", "u@ark.satspath.com"],
        ),
        (MainnetRecord::Onchain, vec!["u@btc.satspath.com"]),
    ] {
        let mut queries = Vec::new();
        let result = discover_with(
            "u@satspath.com",
            1000,
            rail,
            |name| {
                queries.push(name);
                std::future::ready(Err(satspath_sdk::SatsPathError::DnssecUnavailable))
            },
            || 100,
        )
        .await;
        assert!(result.is_err());
        assert_eq!(queries, expected);
    }
}
