(define-constant ERR_UNAUTHORIZED u100)
(define-constant ERR_INVALID_TRAVEL_ID u101)
(define-constant ERR_NOT_VERIFIED u102)
(define-constant ERR_INVALID_AMOUNT u103)
(define-constant ERR_INVALID_RATE u104)
(define-constant ERR_NO_CARBON_SAVINGS u105)
(define-constant ERR_ALREADY_DISTRIBUTED u106)
(define-constant ERR_INVALID_AUTHORITY u107)
(define-constant ERR_INVALID_ADDRESS u108)
(define-constant ERR_INVALID_TIMESTAMP u109)

(define-data-var reward-rate uint u100)
(define-data-var total-rewards-distributed uint u0)
(define-data-var authority-contract (optional principal) none)
(define-data-var baseline-emissions uint u1000)
(define-data-var min-carbon-savings uint u10)

(define-map reward-records
  uint
  {
    traveler: principal,
    travel-id: uint,
    carbon-savings: uint,
    reward-amount: uint,
    timestamp: uint,
    distributed: bool
  }
)

(define-map authorized-oracles
  principal
  {
    active: bool,
    added-by: principal,
    added-at: uint
  }
)

(define-read-only (get-reward-rate)
  (ok (var-get reward-rate))
)

(define-read-only (get-total-rewards)
  (ok (var-get total-rewards-distributed))
)

(define-read-only (get-reward-record (travel-id uint))
  (map-get? reward-records travel-id)
)

(define-read-only (get-baseline-emissions)
  (ok (var-get baseline-emissions))
)

(define-read-only (get-oracle-status (oracle principal))
  (map-get? authorized-oracles oracle)
)

(define-private (validate-amount (amount uint))
  (if (> amount u0)
    (ok true)
    (err ERR_INVALID_AMOUNT))
)

(define-private (validate-rate (rate uint))
  (if (and (> rate u0) (<= rate u1000))
    (ok true)
    (err ERR_INVALID_RATE))
)

(define-private (validate-address (addr principal))
  (if (not (is-eq addr 'SP000000000000000000002Q6VF78))
    (ok true)
    (err ERR_INVALID_ADDRESS))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
    (ok true)
    (err ERR_INVALID_TIMESTAMP))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (asserts! (is-eq tx-sender contract-caller) (err ERR_UNAUTHORIZED))
    (try! (validate-address contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR_INVALID_AUTHORITY))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-reward-rate (new-rate uint))
  (begin
    (asserts! (is-eq tx-sender (unwrap! (var-get authority-contract) (err ERR_INVALID_AUTHORITY))) (err ERR_UNAUTHORIZED))
    (try! (validate-rate new-rate))
    (var-set reward-rate new-rate)
    (ok true)
  )
)

(define-public (set-baseline-emissions (new-baseline uint))
  (begin
    (asserts! (is-eq tx-sender (unwrap! (var-get authority-contract) (err ERR_INVALID_AUTHORITY))) (err ERR_UNAUTHORIZED))
    (try! (validate-amount new-baseline))
    (var-set baseline-emissions new-baseline)
    (ok true)
  )
)

(define-public (add-oracle (oracle principal))
  (begin
    (asserts! (is-eq tx-sender (unwrap! (var-get authority-contract) (err ERR_INVALID_AUTHORITY))) (err ERR_UNAUTHORIZED))
    (try! (validate-address oracle))
    (map-set authorized-oracles oracle
      {
        active: true,
        added-by: tx-sender,
        added-at: block-height
      }
    )
    (ok true)
  )
)

(define-public (remove-oracle (oracle principal))
  (begin
    (asserts! (is-eq tx-sender (unwrap! (var-get authority-contract) (err ERR_INVALID_AUTHORITY))) (err ERR_UNAUTHORIZED))
    (map-set authorized-oracles oracle
      {
        active: false,
        added-by: tx-sender,
        added-at: block-height
      }
    )
    (ok true)
  )
)

(define-public (distribute-rewards (travel-id uint) (traveler principal))
  (let (
      (travel-details (unwrap! (contract-call? .TravelRegistry get-travel-details travel-id) (err ERR_INVALID_TRAVEL_ID)))
      (is-verified (unwrap! (contract-call? .VerificationOracle get-verification-status travel-id) (err ERR_NOT_VERIFIED)))
      (carbon-savings (unwrap! (contract-call? .CarbonCalculator get-emission-savings travel-id) (err ERR_NO_CARBON_SAVINGS)))
      (reward-record (map-get? reward-records travel-id))
      (reward-amount (* carbon-savings (var-get reward-rate)))
    )
    (asserts! is-verified (err ERR_NOT_VERIFIED))
    (asserts! (>= carbon-savings (var-get min-carbon-savings)) (err ERR_NO_CARBON_SAVINGS))
    (asserts! (is-none reward-record) (err ERR_ALREADY_DISTRIBUTED))
    (try! (validate-amount reward-amount))
    (try! (contract-call? .GreenToken mint reward-amount traveler))
    (map-set reward-records travel-id
      {
        traveler: traveler,
        travel-id: travel-id,
        carbon-savings: carbon-savings,
        reward-amount: reward-amount,
        timestamp: block-height,
        distributed: true
      }
    )
    (var-set total-rewards-distributed (+ (var-get total-rewards-distributed) reward-amount))
    (print { event: "rewards-distributed", travel-id: travel-id, amount: reward-amount })
    (ok reward-amount)
  )
)

(define-public (update-min-carbon-savings (new-min uint))
  (begin
    (asserts! (is-eq tx-sender (unwrap! (var-get authority-contract) (err ERR_INVALID_AUTHORITY))) (err ERR_UNAUTHORIZED))
    (try! (validate-amount new-min))
    (var-set min-carbon-savings new-min)
    (ok true)
  )
)