CREATE TABLE dbo.customers (id INT NOT NULL PRIMARY KEY, name NVARCHAR(200) NOT NULL, balance DECIMAL(18,2) NULL, closed_at DATETIME2 NULL);
GO
CREATE TABLE dbo.orders (id INT NOT NULL PRIMARY KEY, customer_id INT NULL, status VARCHAR(20) NOT NULL, total INT NOT NULL, day DATE NOT NULL, created_at DATETIME2 NOT NULL, paid_at DATETIME2 NULL);
GO
CREATE TABLE dbo.order_items (id INT NOT NULL PRIMARY KEY, order_id INT NOT NULL, amount INT NOT NULL);
GO
CREATE TABLE dbo.payments (id INT NOT NULL PRIMARY KEY, customer_id INT NOT NULL, amount INT NOT NULL);
GO
CREATE TABLE dbo.stock (item_id INT NOT NULL, depot_id INT NOT NULL, qty INT NOT NULL, PRIMARY KEY (item_id, depot_id));
GO
CREATE TABLE dbo.items (id INT NOT NULL PRIMARY KEY, changed INT NOT NULL);
GO
CREATE TABLE dbo.log (id INT IDENTITY NOT NULL PRIMARY KEY, note VARCHAR(20) NOT NULL);
GO
CREATE PROCEDURE dbo.p_test AS
BEGIN
  SET NOCOUNT ON;
  SELECT c.id, SUM(o.total) AS s, SUM(p.amount) AS pay FROM dbo.customers c JOIN dbo.orders o ON o.customer_id = c.id JOIN dbo.payments p ON p.customer_id = c.id GROUP BY c.id;
END;
